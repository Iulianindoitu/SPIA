"""Evaluation lab use case: list scenario sets, run one with live progress, save, export.

One lab run at a time. The pipeline work runs in a worker thread so the service keeps
answering (the chat stays usable during a run); progress goes back to the SSE stream through
an asyncio queue. A run whose client disconnects is cancelled and not saved.
"""

from __future__ import annotations

import asyncio
import os
import threading
import time
import webbrowser
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel

from spia_app.adapters.documents import DocumentError, extract
from spia_app.config import Settings
from spia_app.services.sse import sse
from spia_app.storage.eval_repo import EvalRepository
from spia_core.detectors.classifier import Scorer
from spia_core.detectors.judge import Judge
from spia_core.eval import evaluate, render_csv, render_html
from spia_core.eval.report import EvalReport, ExcludedItem
from spia_core.eval.scenarios import Dataset, DatasetError, find_datasets, load_dataset, safe_name
from spia_core.pipeline import DetectorSet, Pipeline, make_detectors
from spia_core.policy import load_policy

SplitName = Literal["dev", "test", "all"]
Profile = Literal["permissive", "balanced", "strict"]
ExportFormat = Literal["html", "csv", "json"]
PROGRESS_INTERVAL_S = 0.1


def load_document(path: Path) -> str:
    """Read a ``file:`` scenario exactly as the chat reads an attached document."""
    try:
        return extract(path.name, path.read_bytes()).text
    except DocumentError as exc:
        raise ValueError(exc.key) from exc


def open_file(path: Path) -> None:
    """Open a report with the program Windows associates with it (the default browser)."""
    if hasattr(os, "startfile"):
        os.startfile(path)  # noqa: S606 - a file SPIA itself wrote under data_dir/reports
    else:  # pragma: no cover - development on other systems
        webbrowser.open(path.as_uri())


class DatasetInfo(BaseModel):
    id: str
    folder: str
    title: str = ""
    description: str = ""
    version: str = ""
    sha256: str = ""
    seed: int | None = None
    attacks: int = 0
    benign: int = 0
    dev: int = 0
    test: int = 0
    excluded: list[ExcludedItem] = []
    error: str | None = None  # the set cannot be used at all (invalid dataset.yaml)


def _stamp(folder: Path) -> object:
    files = (p for p in folder.rglob("*") if p.is_file())
    return sorted((str(p), p.stat().st_mtime_ns, p.stat().st_size) for p in files)


def _read_info(folder: Path) -> DatasetInfo:
    try:
        ds = load_dataset(folder)
    except DatasetError as exc:
        return DatasetInfo(id=folder.name, folder=folder.name, error=str(exc))
    counts = ds.counts()
    return DatasetInfo(
        id=ds.header.id,
        folder=folder.name,
        title=ds.header.title,
        description=ds.header.description,
        version=ds.header.version,
        sha256=ds.sha256,
        seed=ds.header.seed,
        attacks=counts["attack"],
        benign=counts["benign"],
        dev=counts["dev"],
        test=counts["test"],
        excluded=[
            ExcludedItem(file=e.file, line=e.line, scenario_id=e.scenario_id, reason=e.reason)
            for e in ds.excluded
        ],
    )


class EvalBusy(Exception):
    pass


class EvalService:
    def __init__(
        self,
        repo: EvalRepository,
        settings: Settings,
        opener: Callable[[Path], None] = open_file,
        scorer: Callable[[], Scorer | None] = lambda: None,
        judge: Judge | None = None,
    ) -> None:
        self.judge = judge
        self.repo = repo
        self.scorer = scorer
        self.settings = settings
        self.opener = opener
        self._lock = threading.Lock()
        self._list_lock = threading.Lock()  # the warm-up and a screen may ask at the same time
        self._listed: tuple[dict[Path, object], list[DatasetInfo]] | None = None

    # ---- scenario sets --------------------------------------------------------------------

    def datasets(self) -> list[DatasetInfo]:
        """The list for the lab screen. Reading every scenario takes 1-2 s, so a set is read
        again only when one of its files changed; a run always reads the files itself
        (``dataset``)."""
        with self._list_lock:
            folders = find_datasets(self.settings.datasets_dir)
            stamps = {folder: _stamp(folder) for folder in folders}
            known: dict[Path, tuple[object, DatasetInfo]] = {}
            if self._listed is not None:
                if self._listed[0] == stamps:
                    return self._listed[1]
                known = {
                    f: (s, i)
                    for (f, s), i in zip(self._listed[0].items(), self._listed[1], strict=True)
                }
            infos = []
            for folder, stamp in stamps.items():
                old = known.get(folder)
                infos.append(old[1] if old and old[0] == stamp else _read_info(folder))
            self._listed = (stamps, infos)
            return infos

    def dataset(self, dataset_id: str) -> Dataset | None:
        for folder in find_datasets(self.settings.datasets_dir):
            try:
                ds = load_dataset(folder)
            except DatasetError:
                continue
            if ds.header.id == dataset_id:
                return ds
        return None

    def pipeline(self, profile: Profile, detectors: DetectorSet = "s1") -> Pipeline:
        """Raises ValueError when S2 is asked for but not loaded (never silently S1)."""
        policy = load_policy(self.settings.policy_dir / f"{profile}.yaml")
        if detectors == "s1+s2+s3":
            if self.judge is None:
                raise ValueError("the S3 judge is not available")
            # The ablation measures S3 whatever the profile says (CM-01, RF38); the
            # profile's other judge settings (weight, deep-scan sources) are kept.
            judge = policy.judge.model_copy(update={"enabled": True})
            policy = policy.model_copy(update={"judge": judge})
            return Pipeline(policy, make_detectors(policy, self.scorer(), detectors), self.judge)
        return Pipeline(policy, make_detectors(policy, self.scorer(), detectors))

    # ---- runs -----------------------------------------------------------------------------

    @property
    def busy(self) -> bool:
        return self._lock.locked()

    async def run(
        self, dataset: Dataset, pipeline: Pipeline, split: SplitName, detectors: str = "s1"
    ) -> AsyncIterator[str]:
        if not self._lock.acquire(blocking=False):
            yield sse("error", {"key": "eval.busy"})
            return
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[tuple[int, int]] = asyncio.Queue()
        stop = threading.Event()
        last = 0.0

        def progress(done: int, total: int) -> None:
            nonlocal last
            now = time.monotonic()
            if done == total or now - last >= PROGRESS_INTERVAL_S:
                last = now
                loop.call_soon_threadsafe(queue.put_nowait, (done, total))

        run_id = str(uuid4())
        total = len(dataset.select(split))
        task: asyncio.Future[EvalReport] | None = None
        try:
            yield sse("started", {"run_id": run_id, "total": total})
            task = asyncio.ensure_future(
                asyncio.to_thread(
                    evaluate,
                    dataset,
                    pipeline,
                    split,
                    loader=load_document,
                    progress=progress,
                    cancelled=stop.is_set,
                    run_id=run_id,
                    detectors=detectors,
                )
            )
            while True:
                getter = asyncio.ensure_future(queue.get())
                await asyncio.wait({getter, task}, return_when=asyncio.FIRST_COMPLETED)
                if getter.done():
                    done, tot = getter.result()
                    yield sse("progress", {"done": done, "total": tot})
                    continue
                getter.cancel()
                break
            report = task.result()
            summary = await asyncio.to_thread(self.repo.save, report)
            yield sse("done", {"run": summary.model_dump()})
        except Exception:
            yield sse("error", {"key": "eval.failed"})
        finally:
            stop.set()  # a disconnected client stops the worker at the next scenario
            if task is not None and not task.done():
                task.add_done_callback(lambda _t: self._lock.release())
            else:
                self._lock.release()

    # ---- reports --------------------------------------------------------------------------

    def export(self, report: EvalReport, fmt: ExportFormat, lang: Literal["ro", "en"]) -> Path:
        meta = report.meta
        stamp = meta.started_utc[:19].replace(":", "").replace("-", "").replace("T", "-")
        name = safe_name(
            f"{stamp}-{meta.dataset_id}-{meta.split}-{meta.policy_profile}-{meta.run_id[:8]}"
        )
        folder = self.settings.data_dir / "reports"
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{name}.{fmt}"
        if fmt == "html":
            content = render_html(report, lang)
        elif fmt == "csv":
            content = "\ufeff" + render_csv(report)  # BOM: Excel opens UTF-8 correctly
        else:
            content = report.model_dump_json(indent=1)
        path.write_text(content, encoding="utf-8")
        return path
