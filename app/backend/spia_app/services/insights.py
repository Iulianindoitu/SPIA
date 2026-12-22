"""Dashboard (RF27), recent runs for the flow view (RF26) and the filtered audit log (RF24).

Everything is computed from the stored runs, findings, tool calls and audit events, so the
numbers always match what the log can prove (RNF26). Periods are UTC; ISO timestamps sort
as text, so the filters are plain string comparisons on indexed columns.
"""

from __future__ import annotations

import json
import math
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import Connection, Engine, and_, case, func, select

from spia_app.storage.audit_repo import AuditEvent
from spia_app.storage.feedback_repo import FeedbackRepository
from spia_app.storage.schema import event, finding, override, run, tool_call

Period = Literal["24h", "7d", "30d", "all"]
STOPPED = ("BLOCK", "ERROR", "REVIEW")
MAX_EVENTS = 2000


HOURS = {"24h": 24, "7d": 24 * 7, "30d": 24 * 30}


def since_of(period: Period, now: datetime | None = None, back: int = 1) -> str | None:
    """Start of the period; ``back=2`` is the start of the one before it."""
    if period == "all":
        return None
    start = (now or datetime.now(UTC)) - timedelta(hours=HOURS[period] * back)
    return start.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _p95(values: list[float]) -> float | None:
    if not values:
        return None
    data = sorted(values)
    pos = (len(data) - 1) * 0.95
    lo = math.floor(pos)
    hi = min(lo + 1, len(data) - 1)
    return round(data[lo] + (data[hi] - data[lo]) * (pos - lo), 3)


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


class InsightsService:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    # ---- dashboard -------------------------------------------------------------------------

    def dashboard(self, period: Period = "7d", agent_id: str | None = None) -> Dashboard:
        now = datetime.now(UTC)
        since = since_of(period, now)
        cond = []
        if since:
            cond.append(run.c.started_utc >= since)
        if agent_id:
            cond.append(run.c.agent_id == agent_id)
        where = and_(*cond) if cond else None
        bucket: Literal["hour", "day"] = "hour" if period == "24h" else "day"
        cut = 13 if bucket == "hour" else 10

        with self._engine.connect() as conn:
            q = select(
                run.c.id,
                run.c.verdict,
                run.c.latency_ms,
                run.c.started_utc,
                run.c.source,
                run.c.agent_id,
                run.c.shadow,
            )
            rows = conn.execute(q.where(where) if where is not None else q).all()
            ids = [r.id for r in rows]
            fq = select(finding.c.category, finding.c.rule_id, finding.c.run_id).join(
                run, run.c.id == finding.c.run_id
            )
            fq = fq.where(run.c.verdict.in_(("BLOCK", "WARN", "REVIEW")))
            frows = conn.execute(fq.where(where) if where is not None else fq).all()
            slot = func.substr(event.c.ts_utc, 1, cut).label("slot")
            eq = select(
                event.c.stage,
                slot,
                func.sum(event.c.duration_us).label("us"),
                func.count().label("n"),
            ).where(event.c.type == "stage", event.c.duration_us.is_not(None))
            if since:
                eq = eq.where(event.c.ts_utc >= since)
            if agent_id:
                eq = eq.where(event.c.run_id.in_(ids) if ids else event.c.run_id.is_(None))
            stages = conn.execute(eq.group_by(event.c.stage, slot)).all()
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
            overrides = conn.execute(oq.where(where) if where is not None else oq).scalar_one()
            previous = self._previous(conn, period, now, agent_id)

        by_verdict = Counter(r.verdict for r in rows)
        timeline: dict[str, Counter[str]] = defaultdict(Counter)
        for r in rows:
            timeline[r.started_utc[:cut]][r.verdict] += 1
        stage_us: Counter[str] = Counter()
        stage_n: Counter[str] = Counter()
        stage_slots: dict[str, dict[str, float]] = defaultdict(dict)
        for s in stages:
            stage_us[s.stage] += int(s.us)
            stage_n[s.stage] += int(s.n)
            stage_slots[s.slot][s.stage] = round(s.us / s.n / 1000, 3)
        latencies = [r.latency_ms for r in rows]
        n = len(rows)
        return Dashboard(
            period=period,
            since=since,
            requests=n,
            by_verdict=dict(by_verdict),
            block_rate=round(sum(by_verdict[v] for v in STOPPED) / n, 6) if n else None,
            latency_mean_ms=round(sum(latencies) / n, 3) if n else None,
            latency_p95_ms=_p95(latencies),
            stage_latency_ms={k: round(us / stage_n[k] / 1000, 3) for k, us in stage_us.items()},
            stage_timeline=[StageBucket(start=k, ms=v) for k, v in sorted(stage_slots.items())],
            previous=previous,
            timeline=[Bucket(start=k, counts=dict(v)) for k, v in sorted(timeline.items())],
            bucket=bucket,
            categories=dict(Counter(f.category for f in frows).most_common()),
            top_rules=Counter(f.rule_id for f in frows if f.rule_id).most_common(10),
            sources=dict(Counter(r.source for r in rows)),
            agents=dict(Counter(r.agent_id for r in rows)),
            tool_calls={t.state: int(t[1]) for t in tools},
            shadow_passes=sum(1 for r in rows if r.shadow),
            overrides=int(overrides),
            feedback=FeedbackRepository(self._engine).counts(since, agent_id),
        )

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

    def events(
        self,
        *,
        since: str | None = None,
        until: str | None = None,
        verdict: str | None = None,
        detector: str | None = None,
        source: str | None = None,
        stage: str | None = None,
        limit: int = 500,
    ) -> list[AuditEvent]:
        """Events in a period, optionally only for runs with a verdict, detector or source."""
        q = select(event).order_by(event.c.seq.desc()).limit(min(max(limit, 1), MAX_EVENTS))
        if since:
            q = q.where(event.c.ts_utc >= since)
        if until:
            q = q.where(event.c.ts_utc <= until)
        if stage:
            q = q.where(event.c.stage == stage)
        if verdict or source or detector:
            rq = select(run.c.id)
            if verdict:
                rq = rq.where(run.c.verdict == verdict)
            if source:
                rq = rq.where(run.c.source == source)
            if detector:
                rq = rq.where(
                    run.c.id.in_(select(finding.c.run_id).where(finding.c.detector == detector))
                )
            q = q.where(event.c.run_id.in_(rq))
        with self._engine.connect() as conn:
            return [
                AuditEvent(**{**r._mapping, "payload": json.loads(r.payload_json)})
                for r in conn.execute(q)
            ]

    def export_jsonl(self, events: list[AuditEvent], folder: Path) -> Path:
        """JSON Lines (SRS §3.1), oldest first, with the chain hashes for verification."""
        folder.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
        path = folder / f"audit-{stamp}.jsonl"
        with path.open("w", encoding="utf-8") as out:
            for e in sorted(events, key=lambda x: x.seq):
                out.write(json.dumps(e.model_dump(), ensure_ascii=False, sort_keys=True) + "\n")
        return path
