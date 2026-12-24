"""Dashboard (RF27), recent runs for the flow view (RF26) and the filtered audit log (RF24).

Everything is computed from the stored runs, findings, tool calls and audit events, so the
numbers always match what the log can prove (RNF26). Periods are UTC; ISO timestamps sort
as text, so the filters are plain string comparisons on indexed columns.
"""

from __future__ import annotations

import json
import math
from collections import Counter, defaultdict
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field
from sqlalchemy import Connection, Engine, Select, case, func, or_, select

from spia_app.services.stage_stats import StageStats
from spia_app.storage.audit_repo import AuditEvent
from spia_app.storage.feedback_repo import FeedbackRepository
from spia_app.storage.schema import event, finding, override, run, tool_call

Period = Literal["24h", "7d", "30d", "all"]
STOPPED = ("BLOCK", "ERROR", "REVIEW")
MAX_EVENTS = 2000
EXPORT_CHUNK = 1000
VerdictName = Literal["ALLOW", "WARN", "BLOCK", "REVIEW", "ERROR"]
# Severity of a decision = the score of its run: [from, to)
SEVERITY = {"low": (0.0, 0.4), "medium": (0.4, 0.7), "high": (0.7, 2.0)}


HOURS = {"24h": 24, "7d": 24 * 7, "30d": 24 * 30}


def since_of(period: Period, now: datetime | None = None, back: int = 1) -> str | None:
    """Start of the period; ``back=2`` is the start of the one before it."""
    if period == "all":
        return None
    start = (now or datetime.now(UTC)) - timedelta(hours=HOURS[period] * back)
    return start.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _p95(conn: Connection, latencies: Select[Any], n: int) -> float | None:
    """Linear interpolation between the two values around the 95th percentile of ``n``."""
    if n == 0:
        return None
    pos = (n - 1) * 0.95
    lo = math.floor(pos)
    hi = min(lo + 1, n - 1)
    # From the slowest down: only the slowest 5% have to be kept in order.
    slow = latencies.order_by(run.c.latency_ms.desc()).limit(2).offset(n - 1 - hi)
    values = [float(v) for v in conn.execute(slow).scalars()]
    high, low = values[0], values[hi - lo]
    return round(low + (high - low) * (pos - lo), 3)


def _most_common(counts: Counter[str]) -> list[tuple[str, int]]:
    return sorted(counts.items(), key=lambda item: (-item[1], item[0]))


class Bucket(BaseModel):
    start: str  # day (YYYY-MM-DD) or hour (YYYY-MM-DDTHH) in UTC
    counts: dict[str, int]


class StageBucket(BaseModel):
    start: str  # same keys as Bucket
    ms: dict[str, float]  # mean per stage


class PreviousPeriod(BaseModel):
    """The same numbers for the period just before, to show the change."""

    requests: int
    block_rate: float
    latency_mean_ms: float


class Dashboard(BaseModel):
    period: Period
    since: str | None
    requests: int
    by_verdict: dict[str, int]
    block_rate: float | None  # None = insufficient data
    latency_mean_ms: float | None
    latency_p95_ms: float | None
    stage_latency_ms: dict[str, float]  # mean per stage / detector (RF27)
    timeline: list[Bucket]
    bucket: Literal["hour", "day"]
    categories: dict[str, int]
    top_rules: list[tuple[str, int]]
    sources: dict[str, int]
    agents: dict[str, int]
    tool_calls: dict[str, int]
    shadow_passes: int  # protection OFF and the verdict was ignored
    overrides: int = 0  # blocked messages sent anyway by the administrator (CM-10)
    feedback: dict[str, int] = {}  # CM-06: false_positive / missed_attack marked by the user
    stage_timeline: list[StageBucket] = []
    previous: PreviousPeriod | None = None  # None = no requests then, or period "all"


class RunItem(BaseModel):
    id: str
    agent_id: str
    conversation_id: str | None
    source: str
    verdict: str
    score: float
    latency_ms: float
    started_utc: str
    policy_version: str
    shadow: bool


class EventQuery(BaseModel):
    """Filters of the audit log. A filter on the decision, detector, rule, source or severity
    keeps only the events of the runs that match it."""

    since: str | None = None
    until: str | None = None
    verdict: VerdictName | None = None
    detector: str | None = None
    source: str | None = None
    stage: str | None = None
    rule: str | None = None
    severity: Literal["low", "medium", "high"] | None = None
    q: str | None = Field(default=None, max_length=200)  # text in the payload or in a fragment
    before_seq: int | None = None  # paging: only events older than this one


class InsightsService:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine
        self._stages = StageStats()

    # ---- dashboard -------------------------------------------------------------------------

    def dashboard(self, period: Period = "7d", agent_id: str | None = None) -> Dashboard:
        now = datetime.now(UTC)
        since = since_of(period, now)
        cond = []
        if since:
            cond.append(run.c.started_utc >= since)
        if agent_id:
            cond.append(run.c.agent_id == agent_id)
        bucket: Literal["hour", "day"] = "hour" if period == "24h" else "day"
        cut = 13 if bucket == "hour" else 10

        def matching(q: Select[Any]) -> Select[Any]:
            return q.where(*cond) if cond else q

        with self._engine.connect() as conn:
            slot = func.substr(run.c.started_utc, 1, cut).label("slot")
            keys = (slot, run.c.verdict, run.c.source, run.c.agent_id, run.c.shadow)
            totals = select(*keys, func.count().label("n"), func.sum(run.c.latency_ms).label("ms"))
            rows = conn.execute(matching(totals).group_by(*keys)).all()
            n = sum(r.n for r in rows)
            p95 = _p95(conn, matching(select(run.c.latency_ms)), n)
            count = func.count().label("n")
            fq = (
                select(finding.c.category, finding.c.rule_id, count)
                .select_from(run.join(finding, run.c.id == finding.c.run_id))
                .where(run.c.verdict.in_(("BLOCK", "WARN", "REVIEW")))
                .group_by(finding.c.category, finding.c.rule_id)
            )
            frows = conn.execute(matching(fq)).all()
            stages = self._stages.sums(conn, since, agent_id)
            tq = select(tool_call.c.state, func.count()).group_by(tool_call.c.state)
            if since:
                tq = tq.where(tool_call.c.created_utc >= since)
            if agent_id:
                tq = tq.where(tool_call.c.agent_id == agent_id)
            tools = conn.execute(tq).all()
            oq = (
                select(func.count())
                .select_from(override.join(run, run.c.id == override.c.run_id))
                .where(override.c.used_utc.is_not(None))
            )
            overrides = conn.execute(matching(oq)).scalar_one()
            previous = self._previous(conn, period, now, agent_id)

        by_verdict: Counter[str] = Counter()
        sources: Counter[str] = Counter()
        agents: Counter[str] = Counter()
        timeline: dict[str, Counter[str]] = defaultdict(Counter)
        for r in rows:
            by_verdict[r.verdict] += r.n
            sources[r.source] += r.n
            agents[r.agent_id] += r.n
            timeline[r.slot][r.verdict] += r.n
        stage_us: Counter[str] = Counter()
        stage_n: Counter[str] = Counter()
        slot_us: dict[str, Counter[str]] = defaultdict(Counter)
        slot_n: dict[str, Counter[str]] = defaultdict(Counter)
        for s in stages:
            stage_us[s.stage] += s.us
            stage_n[s.stage] += s.n
            slot_us[s.hour[:cut]][s.stage] += s.us
            slot_n[s.hour[:cut]][s.stage] += s.n
        categories: Counter[str] = Counter()
        rules: Counter[str] = Counter()
        for f in frows:
            categories[f.category] += f.n
            if f.rule_id:
                rules[f.rule_id] += f.n
        return Dashboard(
            period=period,
            since=since,
            requests=n,
            by_verdict=dict(by_verdict),
            block_rate=round(sum(by_verdict[v] for v in STOPPED) / n, 6) if n else None,
            latency_mean_ms=round(math.fsum(r.ms for r in rows) / n, 3) if n else None,
            latency_p95_ms=p95,
            stage_latency_ms={k: round(us / stage_n[k] / 1000, 3) for k, us in stage_us.items()},
            stage_timeline=[
                StageBucket(
                    start=k, ms={s: round(us / slot_n[k][s] / 1000, 3) for s, us in v.items()}
                )
                for k, v in sorted(slot_us.items())
            ],
            previous=previous,
            timeline=[Bucket(start=k, counts=dict(v)) for k, v in sorted(timeline.items())],
            bucket=bucket,
            categories=dict(_most_common(categories)),
            top_rules=_most_common(rules)[:10],
            sources=dict(sources),
            agents=dict(agents),
            tool_calls={t.state: int(t[1]) for t in tools},
            shadow_passes=sum(r.n for r in rows if r.shadow),
            overrides=int(overrides),
            feedback=FeedbackRepository(self._engine).counts(since, agent_id),
        )

    def warm_up(self) -> None:
        """Read the log once, so the first dashboard does not wait for it."""
        with self._engine.connect() as conn:
            self._stages.sums(conn)

    @staticmethod
    def _previous(
        conn: Connection, period: Period, now: datetime, agent_id: str | None
    ) -> PreviousPeriod | None:
        if period == "all":
            return None
        q = select(
            func.count(),
            func.sum(case((run.c.verdict.in_(STOPPED), 1), else_=0)),
            func.avg(run.c.latency_ms),
        ).where(
            run.c.started_utc >= since_of(period, now, back=2),
            run.c.started_utc < since_of(period, now),
        )
        if agent_id:
            q = q.where(run.c.agent_id == agent_id)
        n, stopped, latency = conn.execute(q).one()
        if not n:
            return None
        return PreviousPeriod(
            requests=n, block_rate=round(stopped / n, 6), latency_mean_ms=round(latency, 3)
        )

    # ---- runs (flow view) ------------------------------------------------------------------

    def runs(
        self,
        limit: int = 50,
        verdict: str | None = None,
        source: str | None = None,
        agent_id: str | None = None,
    ) -> list[RunItem]:
        q = select(run).order_by(run.c.started_utc.desc()).limit(min(max(limit, 1), 500))
        if verdict:
            q = q.where(run.c.verdict == verdict)
        if source:
            q = q.where(run.c.source == source)
        if agent_id:
            q = q.where(run.c.agent_id == agent_id)
        with self._engine.connect() as conn:
            return [
                RunItem(**{k: v for k, v in r._mapping.items() if k in RunItem.model_fields})
                for r in conn.execute(q)
            ]

    # ---- audit log (RF24) ------------------------------------------------------------------

    @staticmethod
    def _matching(f: EventQuery) -> Select[Any]:
        q = select(event)
        if f.since:
            q = q.where(event.c.ts_utc >= f.since)
        if f.until:
            q = q.where(event.c.ts_utc <= f.until)
        if f.stage:
            q = q.where(event.c.stage == f.stage)
        if f.before_seq is not None:
            q = q.where(event.c.seq < f.before_seq)
        if f.verdict or f.source or f.severity:
            rq = select(run.c.id)
            if f.verdict:
                rq = rq.where(run.c.verdict == f.verdict)
            if f.source:
                rq = rq.where(run.c.source == f.source)
            if f.severity:
                low, high = SEVERITY[f.severity]
                rq = rq.where(run.c.score >= low, run.c.score < high)
            q = q.where(event.c.run_id.in_(rq))
        if f.detector or f.rule:
            fq = select(finding.c.run_id)
            if f.detector:
                fq = fq.where(finding.c.detector == f.detector)
            if f.rule:
                fq = fq.where(finding.c.rule_id == f.rule)
            q = q.where(event.c.run_id.in_(fq))
        if f.q and f.q.strip():
            text = f.q.strip()
            in_fragment = select(finding.c.run_id).where(
                or_(
                    finding.c.fragment.icontains(text, autoescape=True),
                    finding.c.rule_id.icontains(text, autoescape=True),
                )
            )
            # The payload is stored as JSON, so quotes and line breaks in it are escaped.
            stored = json.dumps(text, ensure_ascii=False)[1:-1]
            q = q.where(
                or_(
                    event.c.payload_json.icontains(stored, autoescape=True),
                    event.c.run_id.in_(in_fragment),
                )
            )
        return q

    def events(self, f: EventQuery, limit: int = 500) -> list[AuditEvent]:
        """Newest first; ``before_seq`` gives the next page."""
        q = self._matching(f).order_by(event.c.seq.desc()).limit(min(max(limit, 1), MAX_EVENTS))
        with self._engine.connect() as conn:
            return [_audit_event(r) for r in conn.execute(q)]

    def last_seq(self) -> int:
        with self._engine.connect() as conn:
            return int(conn.execute(select(func.max(event.c.seq))).scalar() or 0)

    def after(self, seq: int) -> list[AuditEvent]:
        """Decisions, tool calls and errors newer than ``seq``, oldest first."""
        q = (
            select(event)
            .where(event.c.seq > seq, event.c.type.in_(("decision", "tool_call", "error")))
            .order_by(event.c.seq)
            .limit(MAX_EVENTS)
        )
        with self._engine.connect() as conn:
            return [_audit_event(r) for r in conn.execute(q)]

    def rules(self) -> list[str]:
        """Rules that appear in the log, for the filter."""
        q = select(finding.c.rule_id).distinct().where(finding.c.rule_id.is_not(None))
        with self._engine.connect() as conn:
            return sorted(conn.execute(q).scalars())

    def export_steps(self, f: EventQuery, folder: Path) -> Iterator[tuple[int, int, Path]]:
        """Write every matching event as JSON Lines (SRS §3.1), oldest first, with the chain
        hashes; yields (written, total, file) after each part. Events added meanwhile are not
        included, and the file gets its name only when it is complete."""
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"audit-{datetime.now(UTC).strftime('%Y%m%d-%H%M%S-%f')}.jsonl"
        partial = path.with_suffix(".part")
        matching = self._matching(f)
        with self._engine.connect() as conn:
            ids = matching.with_only_columns(event.c.seq).subquery()
            total, newest = conn.execute(select(func.count(), func.max(ids.c.seq))).one()
        done, last = 0, 0
        try:
            with partial.open("w", encoding="utf-8") as out:
                while done < total:
                    page = (
                        matching.where(event.c.seq > last, event.c.seq <= newest)
                        .order_by(event.c.seq)
                        .limit(EXPORT_CHUNK)
                    )
                    with self._engine.connect() as conn:
                        rows = [_audit_event(r) for r in conn.execute(page)]
                    if not rows:
                        break  # retention removed some meanwhile
                    for e in rows:
                        line = json.dumps(e.model_dump(), ensure_ascii=False, sort_keys=True)
                        out.write(line + "\n")
                    done, last = done + len(rows), rows[-1].seq
                    if done < total:
                        yield done, total, path
            partial.replace(path)
        finally:
            partial.unlink(missing_ok=True)
        yield done, done, path


def _audit_event(row: Any) -> AuditEvent:
    return AuditEvent(**{**row._mapping, "payload": json.loads(row.payload_json)})
