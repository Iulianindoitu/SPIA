"""RNF05: S2 loads in the background; analyses wait for it instead of running without it."""

from __future__ import annotations

import threading
import time
from pathlib import Path

import pytest

from spia_app.config import Settings
from spia_app.services import classifier as manager_module
from spia_app.services.classifier import ClassifierManager


class SlowScorer:
    def score(self, text: str) -> object:  # pragma: no cover - not called here
        raise AssertionError


def test_waiting_analysis_gets_s2_and_a_finished_load_does_not_block(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(manager_module, "is_installed", lambda *_: True)
    ready: list[object] = []

    def factory(spec: object, threads: int) -> SlowScorer:
        time.sleep(0.4)  # hash check + ONNX load
        return SlowScorer()

    mgr = ClassifierManager(
        Settings(data_dir=tmp_path, secrets="memory"), 2, ready.append, factory=factory
    )
    mgr.start_loading()
    assert mgr.state == "loading"
    threading.Thread(target=mgr.load).start()

    t0 = time.perf_counter()
    mgr.wait_loaded()  # what an analysis does first
    waited = time.perf_counter() - t0
    assert waited >= 0.3 and mgr.scorer is not None and mgr.state == "ready"
    assert ready and ready[0] is mgr.scorer  # the pipeline got S2 before the analysis ran

    t1 = time.perf_counter()
    mgr.wait_loaded()
    assert time.perf_counter() - t1 < 0.05  # nothing pending: no delay


def test_a_failed_or_missing_model_never_blocks(tmp_path: Path) -> None:
    mgr = ClassifierManager(Settings(data_dir=tmp_path, secrets="memory"), 2, lambda _: None)
    mgr.start_loading()  # not installed: nothing pending
    t0 = time.perf_counter()
    mgr.wait_loaded()
    assert time.perf_counter() - t0 < 0.05 and mgr.state == "not_installed"
