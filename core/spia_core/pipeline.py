"""The SPIA analysis pipeline: V → S0 → S1 (→ S2 in stage 5) → S4 (ARCHITECTURE §4).

Fail-closed (RNF06): any exception inside a stage produces verdict ERROR, never a pass.
Deterministic (RNF09): no randomness, no clocks in the decision, only in the timings.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Sequence
from typing import Literal, TypeVar

from spia_core.contracts import (
    MAX_INPUT_CHARS,
    AnalysisInput,
    Decision,
    Finding,
    Span,
    Stage,
    StageTrace,
    Verdict,
)
from spia_core.detectors import Detector
from spia_core.detectors.classifier import ClassifierDetector, Scorer
from spia_core.detectors.judge import Judge, judge_finding
from spia_core.detectors.rules import RuleDetector
from spia_core.engine import EngineResult, aggregate, decide
from spia_core.normalize import NormalizedInput, normalize
from spia_core.policy import Policy

T = TypeVar("T")


CHUNK_OVERLAP = 300  # characters shared by two neighbouring windows of a long document

# Order used to pick the worst window of a document; ERROR first (fail-closed, RNF06).
SEVERITY = {
    Verdict.ALLOW: 0,
    Verdict.WARN: 1,
    Verdict.REVIEW: 2,
    Verdict.BLOCK: 3,
    Verdict.ERROR: 4,
}


def split_text(text: str, size: int, overlap: int) -> list[tuple[int, str]]:
    """Cut ``text`` into ``(offset, window)`` pairs of at most ``size`` characters.

    A window ends at the last line break (or else space) in its second half when there is
    one, so words are rarely cut; the next window starts ``overlap`` characters earlier.
    """
    if size <= 2 * overlap:
        raise ValueError("size must be more than twice the overlap")  # guarantees progress
    windows: list[tuple[int, str]] = []
    start = 0
    while True:
        end = min(start + size, len(text))
        if end < len(text):
            half = start + size // 2
            cut = text.rfind("\n", half, end)
            if cut < 0:
                cut = text.rfind(" ", half, end)
            if cut >= 0:
                end = cut + 1
        windows.append((start, text[start:end]))
        if end >= len(text):
            return windows
        # Start the next window at the beginning of a line when one is near, so a line in
        # the overlap (a bibliographic reference, say) is seen whole, with its context.
        nl = text.rfind("\n", max(start + 1, end - 2 * overlap), end - overlap)
        start = nl + 1 if nl >= 0 else end - overlap


DetectorSet = Literal["s1", "s2", "s1+s2", "s1+s2+s3"]


def make_detectors(
    policy: Policy, scorer: Scorer | None, use: DetectorSet = "s1+s2"
) -> list[Detector]:
    """Detectors switched on or off individually (RF08), e.g. for the ablation study (RF38).

    Asking for S2 without a scorer is a configuration error: a run must never report "S2"
    numbers that were computed without the classifier.
    """
    detectors: list[Detector] = []
    if use in ("s1", "s1+s2", "s1+s2+s3"):
        detectors.append(RuleDetector(policy.rules, policy.citation_factor))
    if use in ("s2", "s1+s2", "s1+s2+s3"):
        if scorer is None:
            raise ValueError("the S2 classifier is not available")
        detectors.append(
            ClassifierDetector(
                scorer,
                policy.classifier_floor,
                {str(k): v for k, v in policy.classifier_logit_shift.items()},
            )
        )
    return detectors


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
    def __init__(
        self,
        policy: Policy,
        detectors: Sequence[Detector] | None = None,
        judge: Judge | None = None,
    ) -> None:
        self.policy = policy
        self.judge = judge  # S3, used only when the policy enables it (CM-01)
        self.detectors: list[Detector] = (
            list(detectors)
            if detectors is not None
            else [RuleDetector(policy.rules, policy.citation_factor)]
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
            result = self._grey_zone(inp, findings, result, traces)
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

    def _grey_zone(
        self,
        inp: AnalysisInput,
        findings: list[Finding],
        result: EngineResult,
        traces: list[StageTrace],
    ) -> EngineResult:
        """S3 (CM-01): a WARN goes to the judge, which can only make the decision stricter.

        With ``judge.sources`` (deep scan), an ALLOW from one of those sources is judged too.
        """
        cfg = self.policy.judge
        if self.judge is None or not cfg.enabled:
            return result
        grey = result.verdict is Verdict.WARN
        deep = result.verdict is Verdict.ALLOW and inp.source in cfg.sources
        if not (grey or deep):
            return result
        t0 = time.perf_counter_ns()
        try:
            opinion = self.judge.judge(inp.text, inp.source)
        except Exception:
            traces.append(
                StageTrace(
                    stage="S3", duration_us=(time.perf_counter_ns() - t0) // 1000, findings=0
                )
            )
            return result  # the judge never relaxes; without it the S4 decision stands
        finding = judge_finding(opinion, cfg.weight)
        traces.append(
            StageTrace(
                stage="S3",
                duration_us=(time.perf_counter_ns() - t0) // 1000,
                findings=1 if finding else 0,
                score=finding.score if finding else 0.0,
            )
        )
        if finding is None:
            return result
        findings.append(finding)
        again = decide(findings, self.policy, inp.source, inp.effective_trust)
        return again if SEVERITY[again.verdict] > SEVERITY[result.verdict] else result

    def analyze_long(self, inp: AnalysisInput, overlap: int = CHUNK_OVERLAP) -> Decision:
        """Analyse a text of any length (an attached document) as one decision.

        The text is cut into windows of at most ``MAX_INPUT_CHARS`` (RF40 holds for every
        window) that overlap by ``overlap`` characters, so a phrase on a boundary is still
        seen whole. The result is the **worst window**, not a sum over the document: a long
        harmless report must not drift into WARN just because it is long. Finding spans are
        moved to document offsets and duplicates from the overlaps are dropped.
        """
        if len(inp.text) <= MAX_INPUT_CHARS:
            return self.analyze(inp)
        started = time.perf_counter_ns()
        # A blank window (a run of empty lines) would fail validation as "empty" and turn
        # the whole document into ERROR; the text as a whole is not blank, so skip it.
        windows = [w for w in split_text(inp.text, MAX_INPUT_CHARS, overlap) if w[1].strip()]
        if not windows:
            return self.analyze(inp.model_copy(update={"text": ""}))  # ERROR: empty input
        decisions = [
            (offset, self.analyze(inp.model_copy(update={"text": chunk})))
            for offset, chunk in windows
        ]
        worst = max(decisions, key=lambda d: (SEVERITY[d[1].verdict], d[1].score))[1]

        seen: set[tuple[object, ...]] = set()
        findings: list[Finding] = []
        for offset, decision in decisions:
            for f in decision.findings:
                span = (
                    Span(start=f.span.start + offset, end=f.span.end + offset) if f.span else None
                )
                key = (
                    f.detector,
                    f.rule_id,
                    f.category,
                    f.view,
                    span,
                    None if span else f.fragment,
                )
                if key not in seen:
                    seen.add(key)
                    findings.append(f.model_copy(update={"span": span}))

        stages: dict[str, StageTrace] = {}
        for _, decision in decisions:
            for tr in decision.stages:
                prev = stages.get(tr.stage)
                stages[tr.stage] = (
                    tr
                    if prev is None
                    else prev.model_copy(
                        update={
                            "duration_us": prev.duration_us + tr.duration_us,
                            "findings": prev.findings + tr.findings,
                            "score": max(prev.score, tr.score),
                        }
                    )
                )
        return worst.model_copy(
            update={
                "findings": tuple(sorted(findings, key=lambda f: f.score, reverse=True)),
                "stages": tuple(stages.values()),
                "latency_ms": round((time.perf_counter_ns() - started) / 1e6, 3),
            }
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
