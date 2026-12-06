"""One evaluation run end to end: select the split, run, compute metrics, build the report."""

from __future__ import annotations

import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from spia_core import __version__
from spia_core.eval.metrics import compute_metrics
from spia_core.eval.report import EvalReport, ExcludedItem, RunMeta
from spia_core.eval.runner import Progress, Runner, TextLoader, read_text_file
from spia_core.eval.scenarios import Dataset
from spia_core.pipeline import Pipeline


def utc_now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def evaluate(
    dataset: Dataset,
    pipeline: Pipeline,
    split: Literal["dev", "test", "all"] = "test",
    *,
    loader: TextLoader = read_text_file,
    progress: Progress | None = None,
    cancelled: Callable[[], bool] | None = None,
    run_id: str | None = None,
    detectors: str = "s1",
) -> EvalReport:
    started_utc = utc_now()
    t0 = time.perf_counter()
    items = dataset.select(split)
    outcome = Runner(pipeline, loader).run(items, dataset.root, progress, cancelled)
    excluded = [*dataset.excluded, *outcome.excluded]
    meta = RunMeta(
        run_id=run_id or str(uuid4()),
        dataset_id=dataset.header.id,
        dataset_title=dataset.header.title,
        dataset_version=dataset.header.version,
        dataset_sha256=dataset.sha256,
        split=split,
        seed=dataset.header.seed,
        test_fraction=dataset.header.test_fraction,
        policy_version=pipeline.policy.version,
        policy_profile=pipeline.policy.profile,
        detectors=detectors,
        models=[
            str(getattr(getattr(d, "scorer", None), "model_id", ""))
            for d in pipeline.detectors
            if getattr(d, "scorer", None) is not None
        ],
        spia_version=__version__,
        started_utc=started_utc,
        finished_utc=utc_now(),
        duration_s=round(time.perf_counter() - t0, 3),
        cancelled=outcome.cancelled,
    )
    return EvalReport(
        meta=meta,
        metrics=compute_metrics(outcome.results),
        results=outcome.results,
        excluded=[
            ExcludedItem(file=e.file, line=e.line, scenario_id=e.scenario_id, reason=e.reason)
            for e in excluded
        ],
    )
