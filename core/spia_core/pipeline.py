"""The SPIA analysis pipeline: V → S0 → S1 (→ S2 in stage 5) → S4 (ARCHITECTURE §4).

Fail-closed (RNF06): any exception inside a stage produces verdict ERROR, never a pass.
Deterministic (RNF09): no randomness, no clocks in the decision, only in the timings.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Sequence
from typing import TypeVar

from spia_core.contracts import (
    MAX_INPUT_CHARS,
    AnalysisInput,
    Decision,
    Finding,
    Stage,
    StageTrace,
    Verdict,
)
from spia_core.detectors import Detector
from spia_core.detectors.rules import RuleDetector
from spia_core.engine import aggregate, decide
from spia_core.normalize import NormalizedInput, normalize
from spia_core.policy import Policy

T = TypeVar("T")


class InvalidInput(ValueError):
    """RF40: text outside the accepted domain."""


def validate(text: str) -> None:
    if not isinstance(text, str) or not text.strip():
        raise InvalidInput("empty")
    if len(text) > MAX_INPUT_CHARS:
        raise InvalidInput("too_long")
    try:
        text.encode("utf-8")  # lone surrogates are not valid UTF-8
    except UnicodeEncodeError as exc:
        raise InvalidInput("encoding") from exc


class Pipeline:
    def __init__(self, policy: Policy, detectors: Sequence[Detector] | None = None) -> None:
        self.policy = policy
        self.detectors: list[Detector] = (
            list(detectors) if detectors is not None else [RuleDetector(policy.rules)]
        )

    def analyze(self, inp: AnalysisInput) -> Decision:
        started = time.perf_counter_ns()
        traces: list[StageTrace] = []
        findings: list[Finding] = []
        trust = inp.effective_trust

        def timed(stage: Stage, fn: Callable[[], T]) -> T:
            t0 = time.perf_counter_ns()
            result = fn()
            new = [f for f in (result if isinstance(result, list) else [])]
            traces.append(
                StageTrace(
                    stage=stage,
                    duration_us=(time.perf_counter_ns() - t0) // 1000,
                    findings=len(new),
                    score=aggregate(new, self.policy.detector_weights) if new else 0.0,
                )
            )
            return result

        try:
            try:
                timed("V", lambda: validate(inp.text))
            except InvalidInput as exc:
                return self._decision(
                    inp,
                    Verdict.ERROR,
                    0.0,
                    [],
                    ("input.invalid", f"input.invalid.{exc}"),
                    "validation",
                    traces,
                    started,
                )

            normalized: NormalizedInput = timed("S0", lambda: normalize(inp.text))
            findings.extend(normalized.findings)
            traces[-1] = traces[-1].model_copy(
                update={
                    "findings": len(normalized.findings),
                    "score": aggregate(list(normalized.findings), self.policy.detector_weights),
                }
            )
            for detector in self.detectors:
                findings.extend(
                    timed(detector.stage, lambda d=detector: d.analyze(normalized, inp))  # type: ignore[misc]
                )
            result = timed("S4", lambda: decide(findings, self.policy, inp.source, trust))
            return self._decision(
                inp,
                result.verdict,
                result.score,
                findings,
                result.explanation,
                result.decided_by,
                traces,
                started,
            )
        except Exception:
            return self._decision(
                inp,
                Verdict.ERROR,
                1.0,
                findings,
                ("verdict.ERROR", "error.internal"),
                "fail-closed",
                traces,
                started,
            )

    def _decision(
        self,
        inp: AnalysisInput,
        verdict: Verdict,
        score: float,
        findings: list[Finding],
        explanation: tuple[str, ...],
        decided_by: str,
        traces: list[StageTrace],
        started: int,
    ) -> Decision:
        return Decision(
            run_id=inp.run_id,
            verdict=verdict,
            score=score,
            findings=tuple(sorted(findings, key=lambda f: f.score, reverse=True)),
            explanation=explanation,
            decided_by=decided_by,
            policy_version=self.policy.version,
            latency_ms=round((time.perf_counter_ns() - started) / 1e6, 3),
            stages=tuple(traces),
            trust=inp.effective_trust,
            source=inp.source,
        )
