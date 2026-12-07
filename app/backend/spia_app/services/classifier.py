"""S2 lifecycle in the app: download on request, verify, load, plug into the pipeline.

States: ``disabled`` (SPIA_S2_ENABLED=false), ``not_installed``, ``downloading``,
``loading``, ``ready``, ``error``. Until S2 is ready the pipeline runs S0 + S1 and the
status is shown in the UI; the model is never loaded unverified (pinned SHA-256).
"""

from __future__ import annotations

import asyncio
import threading
import time
from collections.abc import AsyncIterator, Callable
from typing import Literal

from pydantic import BaseModel

from spia_app.adapters.classifier import (
    MODELS,
    ModelSpec,
    ModelUnavailable,
    OnnxClassifier,
    download,
    is_installed,
)
from spia_app.config import Settings
from spia_app.services.chat import sse
from spia_core.detectors.classifier import Scorer

State = Literal["disabled", "not_installed", "downloading", "loading", "ready", "error"]


class ClassifierStatus(BaseModel):
    state: State
    model: str
    repo: str
    revision: str
    license: str
    size_bytes: int
    threads: int
    load_ms: float | None = None
    error: str | None = None


class ClassifierManager:
    def __init__(
        self,
        settings: Settings,
        threads: int,
        on_ready: Callable[[Scorer | None], None],
        factory: Callable[[ModelSpec, int], Scorer] | None = None,
    ) -> None:
        self.settings = settings
        self.spec = MODELS[settings.s2_model]
        self.threads = threads
        self._on_ready = on_ready
        self._factory = factory or (
            lambda spec, n: OnnxClassifier(settings.models_dir, spec, threads=n)
        )
        self.scorer: Scorer | None = None
        self._state: State = "disabled" if not settings.s2_enabled else "not_installed"
        self._error: str | None = None
        self._load_ms: float | None = None
        self._lock = threading.Lock()
        # Set while no load is pending. The start-up load runs in the background (RNF05:
        # the window must not wait for S2); analyses wait on this instead of running
        # without S2, so protection is never weaker during the first seconds.
        self._settled = threading.Event()
        self._settled.set()

    def start_loading(self) -> None:
        """Mark a background load as pending (call before scheduling ``load``)."""
        if self.settings.s2_enabled and is_installed(self.settings.models_dir, self.spec):
            self._state = "loading"
            self._settled.clear()

    def wait_loaded(self, timeout_s: float = 60.0) -> None:
        """Block until a pending load has finished (ready or failed); immediate otherwise."""
        self._settled.wait(timeout_s)

    @property
    def state(self) -> State:
        return self._state

    def status(self) -> ClassifierStatus:
        return ClassifierStatus(
            state=self._state,
            model=self.spec.name,
            repo=self.spec.repo,
            revision=self.spec.revision,
            license=self.spec.license,
            size_bytes=self.spec.total_bytes,
            threads=self.threads,
            load_ms=self._load_ms,
            error=self._error,
        )

    def load(self) -> None:
        """Verify and load the installed model (blocking; call from a worker thread)."""
        try:
            if not self.settings.s2_enabled:
                return
            if not is_installed(self.settings.models_dir, self.spec):
                self._state = "not_installed"
                return
            self._state, self._error = "loading", None
            t0 = time.perf_counter()
            try:
                self.scorer = self._factory(self.spec, self.threads)
            except (ModelUnavailable, OSError, RuntimeError, ValueError) as exc:
                self.scorer, self._state, self._error = None, "error", str(exc)[:300]
                self._on_ready(None)
                return
            self._load_ms = round((time.perf_counter() - t0) * 1000, 1)
            self._state = "ready"
            self._on_ready(self.scorer)
        finally:
            self._settled.set()

    async def install(self) -> AsyncIterator[str]:
        """Download (with progress), verify and load; streamed as SSE."""
        if not self.settings.s2_enabled:
            yield sse("error", {"key": "classifier.disabled"})
            return
        if not self._lock.acquire(blocking=False):
            yield sse("error", {"key": "classifier.busy"})
            return
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[tuple[int, int]] = asyncio.Queue()
        last = 0.0

        def progress(done: int, total: int) -> None:
            nonlocal last
            now = time.monotonic()
            if done >= total or now - last >= 0.25:
                last = now
                loop.call_soon_threadsafe(queue.put_nowait, (done, total))

        try:
            self._state, self._error = "downloading", None
            task = asyncio.ensure_future(
                asyncio.to_thread(download, self.settings.models_dir, self.spec, progress)
            )
            while True:
                getter = asyncio.ensure_future(queue.get())
                await asyncio.wait({getter, task}, return_when=asyncio.FIRST_COMPLETED)
                if getter.done():
                    done, total = getter.result()
                    yield sse("progress", {"done": done, "total": total})
                    continue
                getter.cancel()
                break
            task.result()
            await asyncio.to_thread(self.load)
            if self.status().state == "ready":  # load() changed the state
                yield sse("done", self.status().model_dump())
            else:
                yield sse("error", {"key": "classifier.load_failed", "detail": self._error})
        except Exception as exc:
            self._state, self._error = "error", str(exc)[:300]
            yield sse("error", {"key": "classifier.download_failed", "detail": self._error})
        finally:
            self._lock.release()
