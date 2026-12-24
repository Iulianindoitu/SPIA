"""The dashboard adds up in SQL and keeps the sums of old events (stage 15). Its numbers must
stay those of a plain count over every row, which is written out here."""

from __future__ import annotations

import math
import random
import statistics
import uuid
from collections import Counter, defaultdict
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, get_args

import pytest
from sqlalchemy import Engine, insert, select

from spia_app.services.insights import STOPPED, InsightsService, Period, since_of
from spia_app.storage.audit_repo import AuditLog
from spia_app.storage.db import make_engine, migrate
from spia_app.storage.schema import event, finding, run
from spia_core.masking import Masker

AGENTS = ("chat", "a", "b")


@pytest.fixture
def engine(tmp_path: Path) -> Iterator[Engine]:
    db = make_engine(f"sqlite:///{(tmp_path / 'sums.db').as_posix()}")
    migrate(db)
    yield db
    db.dispose()


def iso(moment: datetime) -> str:
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def fill(engine: Engine, rnd: random.Random, ages_h: list[float]) -> None:
    now = datetime.now(UTC)
    runs, findings, events = [], [], []
    for age in sorted(ages_h, reverse=True):
        rid, at = str(uuid.UUID(int=rnd.getrandbits(128))), iso(now - timedelta(hours=age))
        verdict = rnd.choice(["ALLOW", "ALLOW", "WARN", "BLOCK", "ERROR"])
        common = {"policy_version": "p", "trust": "x", "score": 0.5, "protection_on": True}
        runs.append(
            {
                **common,
                "id": rid,
                "agent_id": rnd.choice(AGENTS),
                "source": rnd.choice(["user", "web"]),
                "verdict": verdict,
                "latency_ms": rnd.uniform(1, 500),
                "started_utc": at,
                "shadow": rnd.random() < 0.2,
            }
        )
        for stage in ("S0", "S1", "S4"):
            events.append(
                {
                    "run_id": rid,
                    "run_seq": 1,
                    "stage": stage,
                    "type": "stage",
                    "ts_utc": at,
                    "duration_us": rnd.randrange(1, 90_000) if rnd.random() < 0.9 else None,
                    "payload_json": "{}",
                    "prev_hash": "",
                    "hash": uuid.UUID(int=rnd.getrandbits(128)).hex,
                }
            )
        for _ in range(rnd.randrange(3)):
            findings.append(
                {
                    "run_id": rid,
                    "detector": "rules",
                    "stage": "S1",
                    "category": rnd.choice(["x", "y"]),
                    "rule_id": rnd.choice([None, "r1", "r2", "r3"]),
                    "score": 1.0,
                    "view": "text",
                    "message_key": "k",
                }
            )
    with engine.begin() as conn:
        for table, rows in ((run, runs), (finding, findings), (event, events)):
            conn.execute(insert(table), rows)


def expected(engine: Engine, since: str | None, agent: str | None, cut: int) -> dict[str, Any]:
    with engine.connect() as conn:
        every = {r.id: r for r in conn.execute(select(run))}
        rows = [
            r
            for r in every.values()
            if r.started_utc >= (since or "") and agent in (None, r.agent_id)
        ]
        found = [
            f
            for f in conn.execute(select(finding))
            if every[f.run_id] in rows and every[f.run_id].verdict in ("BLOCK", "WARN", "REVIEW")
        ]
        timed = [
            e
            for e in conn.execute(select(event).where(event.c.duration_us.is_not(None)))
            if e.ts_utc >= (since or "") and agent in (None, every[e.run_id].agent_id)
        ]
    timeline: dict[str, Counter[str]] = defaultdict(Counter)
    for r in rows:
        timeline[r.started_utc[:cut]][r.verdict] += 1
    slots: dict[str, dict[str, list[int]]] = defaultdict(lambda: defaultdict(list))
    stages: dict[str, list[int]] = defaultdict(list)
    for e in timed:
        slots[e.ts_utc[:cut]][e.stage].append(e.duration_us)
        stages[e.stage].append(e.duration_us)
    ms = sorted(r.latency_ms for r in rows)
    n, pos = len(rows), (len(rows) - 1) * 0.95
    lo = math.floor(pos)
    p95 = ms[lo] + (ms[min(lo + 1, n - 1)] - ms[lo]) * (pos - lo) if n else None

    def mean_ms(us: list[int]) -> float:
        return round(sum(us) / len(us) / 1000, 3)

    return {
        "requests": n,
        "by_verdict": Counter(r.verdict for r in rows),
        "block_rate": round(sum(r.verdict in STOPPED for r in rows) / n, 6) if n else None,
        "latency_mean_ms": pytest.approx(statistics.mean(ms), abs=1e-3) if n else None,
        "latency_p95_ms": pytest.approx(p95, abs=1e-3) if n else None,
        "timeline": [{"start": k, "counts": v} for k, v in sorted(timeline.items())],
        "stage_latency_ms": {k: mean_ms(v) for k, v in stages.items()},
        "stage_timeline": [
            {"start": k, "ms": {s: mean_ms(us) for s, us in v.items()}}
            for k, v in sorted(slots.items())
        ],
        "categories": Counter(f.category for f in found),
        "top_rules": sorted(
            Counter(f.rule_id for f in found if f.rule_id).items(), key=lambda i: (-i[1], i[0])
        ),
        "sources": Counter(r.source for r in rows),
        "agents": Counter(r.agent_id for r in rows),
        "shadow_passes": sum(r.shadow for r in rows),
    }


def check(engine: Engine, service: InsightsService) -> None:
    for period in get_args(Period):
        for agent in (None, *AGENTS, "nobody"):
            got = service.dashboard(period, agent)
            assert got.since is None or abs(
                datetime.fromisoformat(got.since) - datetime.fromisoformat(since_of(period) or "")
            ) < timedelta(seconds=5)
            want = expected(engine, got.since, agent, 13 if period == "24h" else 10)
            seen = got.model_dump(include=set(want))
            assert seen == want, (period, agent)


def test_same_numbers_as_a_plain_count(engine: Engine) -> None:
    rnd = random.Random(7)  # noqa: S311 - test data
    service = InsightsService(engine)
    check(engine, service)  # an empty log
    # around every border: the start of the periods, and the last minutes, which are not kept
    borders = [24.0, 24 * 7.0, 24 * 30.0]
    ages = [rnd.uniform(0, 24 * 40) for _ in range(250)]
    ages += [b + rnd.uniform(-1, 1) for b in borders for _ in range(20)]
    ages += [rnd.uniform(0, 0.3) for _ in range(20)]
    fill(engine, rnd, ages)
    check(engine, service)
    fill(engine, rnd, [rnd.uniform(0, 0.4) for _ in range(30)])  # newer events are added
    check(engine, service)


def test_sums_follow_retention(engine: Engine) -> None:
    rnd = random.Random(8)  # noqa: S311 - test data
    service = InsightsService(engine)
    fill(engine, rnd, [rnd.uniform(1, 24 * 40) for _ in range(120)])
    check(engine, service)
    log = AuditLog(engine, Masker(b"k" * 32))
    assert log.apply_retention(iso(datetime.now(UTC) - timedelta(days=20))).deleted > 0
    check(engine, service)
