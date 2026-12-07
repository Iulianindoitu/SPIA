"""Analysis runs and their findings (SRS §3.4: Rulare, Constatare)."""

from __future__ import annotations

from collections.abc import Iterable

from pydantic import BaseModel
from sqlalchemy import Engine, insert, select

from spia_app.storage.chat_repo import now_utc
from spia_app.storage.schema import feedback, finding, run
from spia_core.contracts import Decision, StageTrace
from spia_core.masking import Masker


class FindingView(BaseModel):
    detector: str
    stage: str
    category: str
    rule_id: str | None
    score: float
    span_start: int | None
    span_end: int | None
    view: str
    fragment: str | None
    message_key: str


class RunSummary(BaseModel):
    """What the UI needs to render the decision card (RF15, RNF20)."""

    id: str
    verdict: str
    score: float
    decided_by: str | None
    latency_ms: float
    policy_version: str
    protection_on: bool
    shadow: bool
    source: str
    trust: str
    started_utc: str
    findings: list[FindingView] = []
    explanation: list[str] = []
    stages: list[StageTrace] = []
    feedback: str | None = None  # CM-06: false_positive | missed_attack, set by the user


_NON_RULE = {"threshold", "default", "fail-closed", "validation", None}


def explain(summary: RunSummary) -> list[str]:
    """Rebuild the explanation keys of a stored run (same order as the policy engine)."""
    if summary.decided_by == "default":
        head = [f"verdict.default.{summary.verdict}"]
    elif summary.decided_by == "fail-closed":
        head = ["verdict.ERROR", "error.internal"]
    elif summary.decided_by == "validation":
        head = ["input.invalid"]
    elif summary.decided_by not in _NON_RULE:
        head = ["verdict.rule_block"]
    else:
        head = [f"verdict.{summary.verdict}"]
    keys = list(dict.fromkeys(f.message_key for f in summary.findings))[:4]
    return head + keys


class RunRepository:
    def __init__(self, engine: Engine, masker: Masker) -> None:
        self._engine = engine
        self._masker = masker

    def save(
        self,
        decision: Decision,
        *,
        conversation_id: str | None,
        agent_id: str,
        model: str | None,
        protection_on: bool,
    ) -> RunSummary:
        shadow = not protection_on
        started = now_utc()
        findings = [
            FindingView(
                detector=f.detector,
                stage=f.stage,
                category=f.category,
                rule_id=f.rule_id,
                score=f.score,
                span_start=f.span.start if f.span else None,
                span_end=f.span.end if f.span else None,
                view=f.view,
                fragment=self._masker.mask(f.fragment) if f.fragment else None,
                message_key=f.message_key,
            )
            for f in decision.findings
        ]
        with self._engine.begin() as conn:
            conn.execute(
                insert(run).values(
                    id=str(decision.run_id),
                    conversation_id=conversation_id,
                    agent_id=agent_id,
                    source=decision.source.value,
                    trust=decision.trust.value,
                    model=model,
                    policy_version=decision.policy_version,
                    started_utc=started,
                    verdict=decision.verdict.value,
                    score=decision.score,
                    decided_by=decision.decided_by,
                    latency_ms=decision.latency_ms,
                    protection_on=protection_on,
                    shadow=shadow,
                )
            )
            if findings:
                conn.execute(
                    insert(finding),
                    [{"run_id": str(decision.run_id), **f.model_dump()} for f in findings],
                )
        return RunSummary(
            id=str(decision.run_id),
            verdict=decision.verdict.value,
            score=decision.score,
            decided_by=decision.decided_by,
            latency_ms=decision.latency_ms,
            policy_version=decision.policy_version,
            protection_on=protection_on,
            shadow=shadow,
            source=decision.source.value,
            trust=decision.trust.value,
            started_utc=started,
            findings=findings,
            explanation=list(decision.explanation),
            stages=list(decision.stages),
        )

    def summaries(self, run_ids: Iterable[str]) -> dict[str, RunSummary]:
        ids = [i for i in set(run_ids) if i]
        if not ids:
            return {}
        with self._engine.connect() as conn:
            runs = {
                r.id: RunSummary(
                    **{k: v for k, v in r._mapping.items() if k in RunSummary.model_fields}
                )
                for r in conn.execute(select(run).where(run.c.id.in_(ids)))
            }
            rows = conn.execute(
                select(finding).where(finding.c.run_id.in_(ids)).order_by(finding.c.score.desc())
            )
            for row in rows:
                data = {k: v for k, v in row._mapping.items() if k in FindingView.model_fields}
                runs[row.run_id].findings.append(FindingView(**data))
            marks = conn.execute(
                select(feedback.c.run_id, feedback.c.kind).where(feedback.c.run_id.in_(ids))
            )
            for mark in marks:
                runs[mark.run_id].feedback = mark.kind
        for summary in runs.values():
            summary.explanation = explain(summary)
        return runs

    def get(self, run_id: str) -> RunSummary | None:
        return self.summaries([run_id]).get(run_id)
