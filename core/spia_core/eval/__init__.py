"""Evaluation lab (stage 4): scenario sets, batch runs, metrics and reports.

RF36 (YAML scenario sets with an expected result), RF37 (Rd, Rf, latency), RF45 (invalid
scenarios are excluded with a reason, the valid ones still run), ARCHITECTURE §13.2-13.3.
"""

from spia_core.eval.lab import evaluate
from spia_core.eval.metrics import Metrics, compute_metrics
from spia_core.eval.report import EvalReport, render_csv, render_html
from spia_core.eval.runner import Runner, ScenarioResult
from spia_core.eval.scenarios import Dataset, Excluded, Scenario, load_dataset

__all__ = [
    "Dataset",
    "EvalReport",
    "Excluded",
    "Metrics",
    "Runner",
    "Scenario",
    "ScenarioResult",
    "compute_metrics",
    "evaluate",
    "load_dataset",
    "render_csv",
    "render_html",
]
