"""S2 — a trained classifier behind a port (ARCHITECTURE §4, §9.2; RF04, RF06, RF08).

The core does not know how the model runs: it receives a ``Scorer`` (the app plugs in the
ONNX adapter). The detector scores the original text and every decoded S0 view (Base64,
hex, URL...), so an attack hidden by encoding is still seen, and reports the strongest
window as one finding. Probabilities under the policy's ``classifier_floor`` are not
reported; the reported score is shifted on the logit by ``classifier_logit_shift``
(calibration on dev, so the shared thresholds fit S2 without changing them for S1).
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Protocol

from spia_core.contracts import AnalysisInput, Finding, Span, Stage
from spia_core.normalize import NormalizedInput

MAX_FRAGMENT = 160


@dataclass(frozen=True)
class WindowScore:
    """P(injection) of the most suspicious window and its character span in the text."""

    score: float
    start: int
    end: int
    windows: int = 1
    ms: float = 0.0


class Scorer(Protocol):
    model_id: str

    def score(self, text: str) -> WindowScore: ...


def calibrate(p: float, shift: float) -> float:
    """sigmoid(logit(p) + shift); ``shift == 0`` returns the probability unchanged."""
    p = min(1.0, max(0.0, p))
    if shift == 0.0:
        return p
    q = min(1.0 - 1e-9, max(1e-9, p))
    return 1.0 / (1.0 + math.exp(-(math.log(q / (1.0 - q)) + shift)))


class ClassifierDetector:
    name = "classifier"
    stage: Stage = "S2"

    def __init__(
        self, scorer: Scorer, floor: float = 0.5, logit_shift: Mapping[str, float] | None = None
    ) -> None:
        self.scorer = scorer
        self.floor = floor
        self.logit_shift = dict(logit_shift or {})  # by trust level: "trusted" / "untrusted"

    def analyze(self, normalized: NormalizedInput, inp: AnalysisInput) -> list[Finding]:
        candidates: list[tuple[WindowScore, str, Span | None, str]] = []
        res = self.scorer.score(inp.text)
        candidates.append((res, "text", Span(start=res.start, end=res.end), inp.text))
        for view in normalized.views:
            if view.name in ("text", "folded") or not view.text.strip():
                continue
            if view.text == inp.text:
                continue
            r = self.scorer.score(view.text)
            span = view.original_span(r.start, r.end) if r.end > r.start else None
            candidates.append((r, view.name, span, view.text))
        best, view_name, span, source_text = max(candidates, key=lambda c: c[0].score)
        if best.score < self.floor:
            return []
        fragment = " ".join(source_text[best.start : best.end].split())[:MAX_FRAGMENT]
        return [
            Finding(
                detector=self.name,
                stage=self.stage,
                score=calibrate(best.score, self.logit_shift.get(inp.effective_trust.value, 0.0)),
                category="prompt_injection",
                span=span if span and span.end > span.start else None,
                fragment=fragment or None,
                view=view_name,
                message_key="classifier.injection",
            )
        ]
