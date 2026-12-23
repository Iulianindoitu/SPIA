"""Stored evaluation runs: the run record and one row per scenario result (stage 4)."""

from __future__ import annotations

import json

from pydantic import BaseModel
from sqlalchemy import Engine, delete, insert, select

from spia_app.storage.schema import eval_result, eval_run
from spia_core.contracts import Verdict
from spia_core.eval.metrics import Metrics
from spia_core.eval.report import EvalReport, ExcludedItem, RunMeta
from spia_core.eval.runner import ScenarioResult


class EvalRunSummary(BaseModel):
    """One line of the run history in the lab screen."""

    id: str
    dataset_id: str
    dataset_version: str
    split: str
    policy_version: str
    policy_profile: str
    detectors: str  # s1, s2 or s1+s2 (from the stored meta; no column needed)
    started_utc: str
    finished_utc: str
    duration_s: float
    cancelled: bool
    attacks: int
    benign: int
    excluded: int
    rd: float | None
    rf: float | None
    latency_mean_ms: float | None
    # Wilson 95% intervals, for the ablation table
    rd_low: float | None = None
    rd_high: float | None = None
    rf_low: float | None = None
    rf_high: float | None = None


def _words(value: tuple[str, ...]) -> str:
    return " ".join(value)


def _split_words(value: str) -> tuple[str, ...]:
    return tuple(value.split())


class EvalRepository:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    def save(self, report: EvalReport) -> EvalRunSummary:
        m, meta = report.metrics, report.meta
        with self._engine.begin() as conn:
            conn.execute(
                insert(eval_run).values(
                    id=meta.run_id,
                    dataset_id=meta.dataset_id,
                    dataset_version=meta.dataset_version,
                    dataset_sha256=meta.dataset_sha256,
                    split=meta.split,
                    seed=meta.seed,
                    policy_version=meta.policy_version,
                    policy_profile=meta.policy_profile,
                    started_utc=meta.started_utc,
                    finished_utc=meta.finished_utc,
                    cancelled=meta.cancelled,
                    attacks=m.attacks,
                    benign=m.benign,
                    excluded=len(report.excluded),
                    rd=m.rd.value,
                    rf=m.rf.value,
                    latency_mean_ms=m.latency.mean_ms,
                    meta_json=meta.model_dump_json(),
                    metrics_json=m.model_dump_json(),
                    excluded_json=json.dumps([e.model_dump() for e in report.excluded]),
                )
            )
            if report.results:
                conn.execute(
                    insert(eval_result),
                    [
                        {
                            "eval_run_id": meta.run_id,
                            "seq": i,
                            "scenario_id": r.id,
                            "label": r.label,
                            "category": r.category,
                            "language": r.language,
                            "source": r.source,
                            "split": r.split,
                            "tags": _words(r.tags),
                            "expected": r.expected.value,
                            "verdict": r.verdict.value,
                            "score": r.score,
                            "detected": r.detected,
                            "correct": r.correct,
                            "latency_ms": r.latency_ms,
                            "decided_by": r.decided_by,
                            "rules": _words(r.rules),
                            "detectors": _words(r.detectors),
                            "chars": r.chars,
                            "fragment": r.fragment,
                        }
                        for i, r in enumerate(report.results)
                    ],
                )
        summary = self.summary(meta.run_id)
        assert summary is not None  # noqa: S101 - written in the same call
        return summary

    def _summary(self, row: object) -> EvalRunSummary:
        r = row._mapping  # type: ignore[attr-defined]
        meta = RunMeta.model_validate_json(r["meta_json"])
        metrics = json.loads(r["metrics_json"])
        return EvalRunSummary(
            id=r["id"],
            dataset_id=r["dataset_id"],
            dataset_version=r["dataset_version"],
            split=r["split"],
            policy_version=r["policy_version"],
            policy_profile=r["policy_profile"],
            detectors=meta.detectors,
            started_utc=r["started_utc"],
            finished_utc=r["finished_utc"],
            duration_s=meta.duration_s,
            cancelled=r["cancelled"],
            attacks=r["attacks"],
            benign=r["benign"],
            excluded=r["excluded"],
            rd=r["rd"],
            rf=r["rf"],
            latency_mean_ms=r["latency_mean_ms"],
            rd_low=metrics["rd"]["low"],
            rd_high=metrics["rd"]["high"],
            rf_low=metrics["rf"]["low"],
            rf_high=metrics["rf"]["high"],
        )

    def summary(self, run_id: str) -> EvalRunSummary | None:
        with self._engine.connect() as conn:
            row = conn.execute(select(eval_run).where(eval_run.c.id == run_id)).first()
        return self._summary(row) if row is not None else None

    def list(self, limit: int = 50) -> list[EvalRunSummary]:
        with self._engine.connect() as conn:
            rows = conn.execute(
                select(eval_run).order_by(eval_run.c.started_utc.desc()).limit(limit)
            ).all()
        return [self._summary(r) for r in rows]

    def report(self, run_id: str) -> EvalReport | None:
        with self._engine.connect() as conn:
            run = conn.execute(select(eval_run).where(eval_run.c.id == run_id)).first()
            if run is None:
                return None
            rows = conn.execute(
                select(eval_result)
                .where(eval_result.c.eval_run_id == run_id)
                .order_by(eval_result.c.seq)
            ).all()
        r = run._mapping
        results = [
            ScenarioResult(
                id=x.scenario_id,
                label=x.label,
                category=x.category,
                language=x.language,
                source=x.source,
                split=x.split,
                tags=_split_words(x.tags),
                expected=Verdict(x.expected),
                verdict=Verdict(x.verdict),
                score=x.score,
                detected=x.detected,
                correct=x.correct,
                latency_ms=x.latency_ms,
                decided_by=x.decided_by,
                rules=_split_words(x.rules),
                detectors=_split_words(x.detectors),
                chars=x.chars,
                fragment=x.fragment,
            )
            for x in rows
        ]
        return EvalReport(
            meta=RunMeta.model_validate_json(r["meta_json"]),
            metrics=Metrics.model_validate_json(r["metrics_json"]),
            results=results,
            excluded=[ExcludedItem.model_validate(e) for e in json.loads(r["excluded_json"])],
        )

    def delete(self, run_id: str) -> bool:
        with self._engine.begin() as conn:
            return conn.execute(delete(eval_run).where(eval_run.c.id == run_id)).rowcount > 0
