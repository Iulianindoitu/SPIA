"""User studies of the SRS run from the application (RNF17 SUS, RNF18 integration time).

The sessions need people; this module makes them cheap to run. The moderator records the
tasks, the participant answers the SUS questionnaire in the application, and the time of the
first intercepted call of an integration is read from SPIA's own records, not from a watch.
Results go to CSV files in a folder OUTSIDE the data folder (``SPIA_STUDY_DIR``), because the
protocol gives every participant a fresh data folder: the results of all sessions accumulate
in one place, in the format of ``scripts/study_score.py``.

The scoring (Brooke 1996 for SUS, Student t intervals) lives here and the script imports it.
"""

from __future__ import annotations

import csv
import math
import re
import statistics
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Engine, select, union_all

from spia_app.storage.schema import run, tool_call

SUS_TARGET, MIN_PARTICIPANTS, MINUTES_TARGET = 75.0, 5, 30.0
MIN_SESSIONS = 3  # integration sessions (docs/studies/INTEGRARE.md); the SRS sets no number
CHAT_AGENT = "chat"  # the chat's own runs are not an integration
# Two-sided 95 % Student t quantiles for small samples (df = n - 1).
T95 = {1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306,
       9: 2.262, 10: 2.228, 11: 2.201, 12: 2.179, 13: 2.160, 14: 2.145, 15: 2.131,
       19: 2.093, 24: 2.064, 29: 2.045}  # fmt: skip

SUS_FILE, TASKS_FILE, INTEGRATION_FILE = (
    "sus-results.csv",
    "sus-tasks.csv",
    "integration-results.csv",
)
SUS_HEADER = ["participant", "role", *(f"q{i}" for i in range(1, 11))]
TASKS_HEADER = ["participant", "task", "done", "note"]
INTEGRATION_HEADER = ["participant", "start", "first_call", "note"]
_CODE = re.compile(r"^[A-Za-z0-9_-]{1,20}$")
_CLOCK = re.compile(r"^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$")


# ---- scoring (shared with scripts/study_score.py) ------------------------------------------


def t95(df: int) -> float:
    known = [k for k in T95 if k <= df]
    return T95[max(known)] if known else T95[1]


def sus_score(answers: list[int]) -> float:
    """Brooke (1996): odd items score - 1, even items 5 - score, sum x 2.5 (0-100)."""
    if len(answers) != 10 or any(a not in (1, 2, 3, 4, 5) for a in answers):
        raise ValueError("SUS needs 10 answers between 1 and 5")
    total = sum(a - 1 if i % 2 == 0 else 5 - a for i, a in enumerate(answers))
    return total * 2.5


def summary(values: list[float]) -> tuple[float, float, float, float]:
    """Mean, standard deviation and the 95 % confidence interval of the mean."""
    mean = statistics.mean(values)
    if len(values) < 2:
        return mean, 0.0, mean, mean
    sd = statistics.stdev(values)
    half = t95(len(values) - 1) * sd / math.sqrt(len(values))
    return mean, sd, mean - half, mean + half


def minutes(start: str, end: str) -> float:
    def parse(clock: str) -> datetime:
        clock = clock.strip()
        return datetime.strptime(clock, "%H:%M:%S" if clock.count(":") == 2 else "%H:%M")

    return (parse(end) - parse(start)).total_seconds() / 60


# ---- the API's models ----------------------------------------------------------------------


class TaskResult(BaseModel):
    task: int = Field(ge=1, le=20)
    done: bool
    note: str = Field(default="", max_length=300)


class SusEntry(BaseModel):
    participant: str
    role: str = Field(min_length=1, max_length=40)
    answers: list[int] = Field(min_length=10, max_length=10)
    tasks: list[TaskResult] = Field(default_factory=list, max_length=20)

    @field_validator("participant")
    @classmethod
    def _code(cls, value: str) -> str:
        if not _CODE.match(value):
            raise ValueError("participant code: letters, digits, - or _ (max 20)")
        return value

    @field_validator("answers")
    @classmethod
    def _likert(cls, value: list[int]) -> list[int]:
        if any(a not in (1, 2, 3, 4, 5) for a in value):
            raise ValueError("every answer is between 1 and 5")
        return value


class IntegrationEntry(BaseModel):
    participant: str
    start: str  # local clock time HH:MM[:SS], noted when the participant got the materials
    first_call: str  # local clock time of the first intercepted call
    note: str = Field(default="", max_length=300)

    @field_validator("participant")
    @classmethod
    def _code(cls, value: str) -> str:
        return SusEntry._code(value)

    @field_validator("start", "first_call")
    @classmethod
    def _clock(cls, value: str) -> str:
        if not _CLOCK.match(value.strip()):
            raise ValueError("time as HH:MM or HH:MM:SS")
        return value.strip()


class SusRow(BaseModel):
    participant: str
    role: str
    score: float


class IntegrationRow(BaseModel):
    participant: str
    start: str
    first_call: str
    minutes: float


class Stats(BaseModel):
    n: int
    mean: float | None
    sd: float | None
    low: float | None
    high: float | None
    max: float | None = None
    met: bool


class StudyResults(BaseModel):
    directory: str
    next_participant: str
    sus: list[SusRow]
    sus_stats: Stats
    integration: list[IntegrationRow]
    integration_stats: Stats


class FirstCall(BaseModel):
    since: str
    first_call: str | None  # local HH:MM:SS
    agent_id: str | None
    minutes: float | None


class DuplicateParticipant(ValueError):
    pass


# ---- the service ---------------------------------------------------------------------------


def _read(path: Path) -> list[dict[str, str]]:
    if not path.is_file():
        return []
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def _append(path: Path, header: list[str], rows: list[list[str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new = not path.is_file()
    with path.open("a", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        if new:
            writer.writerow(header)
        writer.writerows(rows)


def _stats(values: list[float], met: bool, with_max: bool = False) -> Stats:
    if not values:
        return Stats(n=0, mean=None, sd=None, low=None, high=None, met=False)
    mean, sd, low, high = summary(values)
    return Stats(
        n=len(values),
        mean=round(mean, 2),
        sd=round(sd, 2),
        low=round(low, 2),
        high=round(high, 2),
        max=round(max(values), 2) if with_max else None,
        met=met,
    )


class StudyService:
    def __init__(self, directory: Path, engine: Engine) -> None:
        self.directory = directory
        self._engine = engine

    def results(self) -> StudyResults:
        sus = [
            SusRow(
                participant=r["participant"],
                role=r.get("role", ""),
                score=sus_score([int(r[f"q{i}"]) for i in range(1, 11)]),
            )
            for r in _read(self.directory / SUS_FILE)
        ]
        integ = [
            IntegrationRow(
                participant=r["participant"],
                start=r["start"],
                first_call=r["first_call"],
                minutes=round(minutes(r["start"], r["first_call"]), 2),
            )
            for r in _read(self.directory / INTEGRATION_FILE)
        ]
        scores = [s.score for s in sus]
        times = [i.minutes for i in integ]
        sus_met = len(scores) >= MIN_PARTICIPANTS and statistics.mean(scores) >= SUS_TARGET
        integ_met = len(times) >= MIN_SESSIONS and max(times) < MINUTES_TARGET
        used = {s.participant for s in sus} | {i.participant for i in integ}
        n = 1
        while f"P{n}" in used:
            n += 1
        return StudyResults(
            directory=str(self.directory),
            next_participant=f"P{n}",
            sus=sus,
            sus_stats=_stats(scores, sus_met),
            integration=integ,
            integration_stats=_stats(times, integ_met if times else False, with_max=True),
        )

    def add_sus(self, entry: SusEntry) -> SusRow:
        if any(r["participant"] == entry.participant for r in _read(self.directory / SUS_FILE)):
            raise DuplicateParticipant(entry.participant)
        _append(
            self.directory / SUS_FILE,
            SUS_HEADER,
            [[entry.participant, entry.role, *(str(a) for a in entry.answers)]],
        )
        if entry.tasks:
            _append(
                self.directory / TASKS_FILE,
                TASKS_HEADER,
                [
                    [entry.participant, str(t.task), "1" if t.done else "0", t.note]
                    for t in entry.tasks
                ],
            )
        return SusRow(
            participant=entry.participant, role=entry.role, score=sus_score(entry.answers)
        )

    def add_integration(self, entry: IntegrationEntry) -> IntegrationRow:
        rows = _read(self.directory / INTEGRATION_FILE)
        if any(r["participant"] == entry.participant for r in rows):
            raise DuplicateParticipant(entry.participant)
        took = minutes(entry.start, entry.first_call)
        if took <= 0:
            raise ValueError("the first call must come after the start")
        _append(
            self.directory / INTEGRATION_FILE,
            INTEGRATION_HEADER,
            [[entry.participant, entry.start, entry.first_call, entry.note]],
        )
        return IntegrationRow(
            participant=entry.participant,
            start=entry.start,
            first_call=entry.first_call,
            minutes=round(took, 2),
        )

    def first_call_since(self, since: str, now: datetime | None = None) -> FirstCall:
        """The first request of an agent (an ``ingest`` or a tool call; not the chat) at or
        after ``since``, a local clock time of today: the stop of an integration session."""
        if not _CLOCK.match(since.strip()):
            raise ValueError("time as HH:MM or HH:MM:SS")
        local_now = (now or datetime.now(UTC)).astimezone()
        parts = [int(p) for p in since.strip().split(":")] + [0]
        start_local = local_now.replace(
            hour=parts[0], minute=parts[1], second=parts[2], microsecond=0
        )
        start_utc = start_local.astimezone(UTC).isoformat(timespec="milliseconds")
        start_utc = start_utc.replace("+00:00", "Z")
        first = union_all(
            select(run.c.started_utc.label("ts"), run.c.agent_id.label("agent")).where(
                run.c.agent_id != CHAT_AGENT, run.c.started_utc >= start_utc
            ),
            select(tool_call.c.created_utc.label("ts"), tool_call.c.agent_id.label("agent")).where(
                tool_call.c.created_utc >= start_utc
            ),
        ).subquery()
        query = select(first.c.ts, first.c.agent).order_by(first.c.ts).limit(1)
        with self._engine.connect() as conn:
            row = conn.execute(query).first()
        if row is None:
            return FirstCall(since=since.strip(), first_call=None, agent_id=None, minutes=None)
        when = datetime.fromisoformat(str(row.ts).replace("Z", "+00:00")).astimezone()
        clock = when.strftime("%H:%M:%S")
        return FirstCall(
            since=since.strip(),
            first_call=clock,
            agent_id=str(row.agent),
            minutes=round(minutes(since, clock), 2),
        )
