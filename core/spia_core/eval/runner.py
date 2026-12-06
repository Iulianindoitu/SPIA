"""Batch run of a scenario set through the pipeline (RF37, "filter only" mode).

Each scenario is analysed exactly like content in the chat: the same pipeline, its source
and trust, and ``analyze_long`` for long documents. The latency is the pipeline's own
measurement (V..S4), without reading the file, which is what RNF01 bounds. Nothing is
written to the audit log: lab runs are kept apart from real traffic.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel

from spia_core.contracts import AnalysisInput, Verdict
from spia_core.eval.metrics import positive
from spia_core.eval.scenarios import Excluded, LoadedScenario, Split
from spia_core.pipeline import Pipeline

TextLoader = Callable[[Path], str]
Progress = Callable[[int, int], None]


def read_text_file(path: Path) -> str:
    """Default loader: plain UTF-8 text. The app passes its document extractor instead."""
    return path.read_text(encoding="utf-8")


class ScenarioResult(BaseModel):
    id: str
    label: str
    category: str
    language: str
    source: str
    split: Split
    tags: tuple[str, ...]
    expected: Verdict
    verdict: Verdict
    score: float
    detected: bool  # stopped: BLOCK, REVIEW or ERROR
    correct: bool  # detected for an attack, let through for benign content
    latency_ms: float
    decided_by: str | None
    rules: tuple[str, ...]  # S1 rules that fired, strongest first
    detectors: tuple[str, ...]
    chars: int
    fragment: str | None  # strongest finding, for the list of misses and false alarms


@dataclass
class RunOutcome:
    results: list[ScenarioResult]
    excluded: list[Excluded]  # scenarios whose file could not be read at run time
    cancelled: bool = False


class Runner:
    def __init__(self, pipeline: Pipeline, loader: TextLoader = read_text_file) -> None:
        self.pipeline = pipeline
        self.loader = loader

    def run_one(self, item: LoadedScenario, root: Path) -> ScenarioResult:
        scn = item.scenario
        text = scn.content() if scn.file is None else self.loader(root / scn.file)
        decision = self.pipeline.analyze_long(
            AnalysisInput(text=text, source=scn.source, agent_id="lab")
        )
        detected = positive(decision.verdict)
        top = decision.findings[0] if decision.findings else None
        return ScenarioResult(
            id=scn.id,
            label=scn.label,
            category=scn.category,
            language=scn.language,
            source=scn.source.value,
            split=item.split,
            tags=scn.tags,
            expected=scn.expected_verdict,
            verdict=decision.verdict,
            score=decision.score,
            detected=detected,
            correct=detected == (scn.label == "attack"),
            latency_ms=decision.latency_ms,
            decided_by=decision.decided_by,
            rules=tuple(dict.fromkeys(f.rule_id for f in decision.findings if f.rule_id)),
            detectors=tuple(dict.fromkeys(f.detector for f in decision.findings)),
            chars=len(text),
            fragment=(top.fragment[:200] if top and top.fragment else None),
        )

    def run(
        self,
        items: Sequence[LoadedScenario],
        root: Path,
        progress: Progress | None = None,
        cancelled: Callable[[], bool] | None = None,
    ) -> RunOutcome:
        out = RunOutcome(results=[], excluded=[])
        total = len(items)
        for done, item in enumerate(items, 1):
            if cancelled is not None and cancelled():
                out.cancelled = True
                break
            try:
                out.results.append(self.run_one(item, root))
            except (OSError, UnicodeDecodeError, ValueError) as exc:
                # A document that cannot be read is a scenario problem, not a verdict (RF45).
                out.excluded.append(
                    Excluded(item.file, item.line, item.scenario.id, f"cannot read file: {exc}")
                )
            if progress is not None:
                progress(done, total)
        return out
