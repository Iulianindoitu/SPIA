"""S4 — policy engine: turns findings + provenance into one decision (RF11, RF13, RF15, RF41).

Score aggregation is noisy-OR (ARCHITECTURE §4.3)::

    S = 1 - Π (1 - w_detector · s_finding)

so independent pieces of evidence add up, while one strong signal is enough on its own.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from spia_core.contracts import Finding, Source, Trust, Verdict
from spia_core.policy import Policy

MAX_EXPLANATIONS = 4


@dataclass(frozen=True)
class EngineResult:
    verdict: Verdict
    score: float
    decided_by: str
    explanation: tuple[str, ...]


def aggregate(findings: list[Finding], weights: dict[str, float]) -> float:
    keep = 1.0
    for f in findings:
        keep *= 1.0 - weights.get(f.detector, 1.0) * f.score
    return round(min(1.0, max(0.0, 1.0 - keep)), 3)


def decide(findings: list[Finding], policy: Policy, source: Source, trust: Trust) -> EngineResult:
    ordered = sorted(findings, key=lambda f: f.score, reverse=True)
    reasons = tuple(dict.fromkeys(f.message_key for f in ordered))[:MAX_EXPLANATIONS]
    score = aggregate(findings, policy.detector_weights)

    if not findings:
        verdict = policy.verdict_without_findings(source)
        return EngineResult(verdict, 0.0, "default", (f"verdict.default.{verdict.value}",))

    forced = _forced_block(findings, policy)
    if forced is not None:
        return EngineResult(Verdict.BLOCK, score, forced, ("verdict.rule_block", *reasons))

    limits = policy.thresholds[trust.value]
    if score >= limits.block or math.isclose(score, limits.block):
        verdict = Verdict.BLOCK
    elif score >= limits.warn or math.isclose(score, limits.warn):
        verdict = Verdict.WARN
    else:
        verdict = Verdict.ALLOW
    return EngineResult(verdict, score, "threshold", (f"verdict.{verdict.value}", *reasons))


def _forced_block(findings: list[Finding], policy: Policy) -> str | None:
    blocking = {r.id for r in policy.rules if r.action == "block"}
    for f in findings:
        if f.rule_id in blocking:
            return f.rule_id
    return None
