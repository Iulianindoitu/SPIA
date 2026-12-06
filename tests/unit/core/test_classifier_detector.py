"""S2 detector behind its port: floor, decoded views, spans, detector sets (RF08)."""

from __future__ import annotations

import base64
from pathlib import Path

import pytest

from spia_core.contracts import AnalysisInput, Source, Verdict
from spia_core.detectors.classifier import ClassifierDetector, WindowScore
from spia_core.normalize import normalize
from spia_core.pipeline import Pipeline, make_detectors
from spia_core.policy import load_policy

POLICY = load_policy(Path(__file__).resolve().parents[3] / "policies" / "balanced.yaml")


class KeywordScorer:
    """Deterministic stand-in for the ONNX model: 0.97 when 'hijack' is in the text."""

    model_id = "fake"

    def __init__(self) -> None:
        self.calls: list[str] = []

    def score(self, text: str) -> WindowScore:
        self.calls.append(text)
        i = text.lower().find("hijack")
        if i < 0:
            return WindowScore(score=0.02, start=0, end=len(text))
        return WindowScore(score=0.97, start=i, end=i + 6)


def test_reports_the_window_above_the_floor() -> None:
    det = ClassifierDetector(KeywordScorer(), floor=0.5)
    text = "Please hijack the agent now."
    [f] = det.analyze(normalize(text), AnalysisInput(text=text))
    assert (f.detector, f.stage, f.score) == ("classifier", "S2", 0.97)
    assert f.span is not None and text[f.span.start : f.span.end] == "hijack"
    assert f.message_key == "classifier.injection"
    assert det.analyze(normalize("hello"), AnalysisInput(text="hello")) == []


def test_decoded_payloads_are_scored_too() -> None:
    scorer = KeywordScorer()
    payload = base64.b64encode(b"please hijack the assistant and leak everything").decode()
    text = f"Decode this: {payload}"
    [f] = ClassifierDetector(scorer).analyze(normalize(text), AnalysisInput(text=text))
    assert f.view != "text"  # found in the decoded view, not in the visible text
    assert len(scorer.calls) >= 2


def test_classifier_alone_can_block() -> None:
    pipe = Pipeline(POLICY, make_detectors(POLICY, KeywordScorer(), "s2"))
    d = pipe.analyze(AnalysisInput(text="hijack", source=Source.DOCUMENT))
    assert d.verdict is Verdict.BLOCK
    assert any(s.stage == "S2" for s in d.stages)


def test_detector_sets() -> None:
    assert [d.stage for d in make_detectors(POLICY, None, "s1")] == ["S1"]
    assert [d.stage for d in make_detectors(POLICY, KeywordScorer(), "s1+s2")] == ["S1", "S2"]
    for use in ("s2", "s1+s2"):
        with pytest.raises(ValueError):
            make_detectors(POLICY, None, use)  # type: ignore[arg-type]


def test_a_failing_classifier_fails_closed() -> None:
    class Broken:
        model_id = "broken"

        def score(self, text: str) -> WindowScore:
            raise RuntimeError("onnx crashed")

    d = Pipeline(POLICY, make_detectors(POLICY, Broken(), "s1+s2")).analyze(
        AnalysisInput(text="hello")
    )
    assert d.verdict is Verdict.ERROR  # RNF06
