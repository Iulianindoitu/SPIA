"""S3 — LLM judge for the grey zone (CM-01, ARCHITECTURE §4).

Only a WARN decision (score between the warn and block thresholds) is sent to the judge, so
the cost of a language model is paid rarely, and outside the RNF01 latency budget. The judge
can only make a decision stricter: its finding is added and S4 decides again, and the final
verdict is the more severe of the two. If the judge fails, the S4 decision stands and the
failure is recorded (it never relaxes anything, so this does not weaken fail-closed).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from spia_core.contracts import Finding, Source


@dataclass(frozen=True)
class JudgeVerdict:
    injection: bool
    confidence: float  # 0..1
    reason: str = ""


class Judge(Protocol):
    model_id: str

    def judge(self, text: str, source: Source) -> JudgeVerdict: ...


def judge_finding(verdict: JudgeVerdict, weight: float) -> Finding | None:
    """The judge's opinion as a finding (none when it sees no injection)."""
    if not verdict.injection:
        return None
    score = max(0.0, min(1.0, verdict.confidence * weight))
    return Finding(
        detector="judge",
        stage="S3",
        score=score,
        category="prompt_injection",
        fragment=verdict.reason[:160] or None,
        message_key="judge.injection",
    )
