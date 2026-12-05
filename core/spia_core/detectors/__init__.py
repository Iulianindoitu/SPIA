"""Detectors (S1 rules, S2 classifier, S3 LLM judge) behind one interface (RNF24)."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from spia_core.contracts import AnalysisInput, Finding, Stage
from spia_core.normalize import NormalizedInput


@runtime_checkable
class Detector(Protocol):
    """A detector reports findings and never decides (SRS §3.5)."""

    name: str
    stage: Stage

    def analyze(self, normalized: NormalizedInput, inp: AnalysisInput) -> list[Finding]: ...
