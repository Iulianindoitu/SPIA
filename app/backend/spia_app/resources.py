"""How SPIA shares the computer with the user's other programs: CPU, RAM and GPU.

The heavy part is the language model (Ollama). SPIA controls it through three knobs:

* **CPU threads** (``num_thread``): derived from ``SPIA_CPU_SHARE`` (default 0.55), i.e. the
  model may keep busy about half of the logical processors and the rest stays free for
  the desktop. On a CPU with SMT, one thread per *physical* core already reaches ~50% of the
  load shown by Task Manager; more threads than physical cores compete for the same cores
  and memory bandwidth (measured: see PROJECT_CONTEXT, "Plasarea modelului").
* **RAM**: the model weights must be in memory while it answers. SPIA asks Ollama to
  unload the model after ``SPIA_CHAT_KEEP_ALIVE`` of inactivity, so the RAM comes back
  when the chat is not used, and keeps the context window (``num_ctx``, which sizes the KV
  cache) fixed, because changing it forces a reload.
* **GPU layers** (``num_gpu``): on a laptop with an integrated GPU the "VRAM" is the same
  system RAM, so offloading saves no memory; it only moves work. The default is CPU-only
  (measured: same generation speed, ~2 GB less RAM, the screen's GPU stays free).

The analysis pipeline itself (S0-S4) is light (milliseconds per message) and runs in a
worker thread, so it never blocks the interface.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from functools import lru_cache

import psutil
from pydantic import BaseModel

from spia_app.adapters.ollama import LoadedModel
from spia_app.config import Settings


@lru_cache(maxsize=1)
def cpu_counts() -> tuple[int, int]:
    """(logical processors, physical cores); falls back to logical when unknown."""
    logical = psutil.cpu_count(logical=True) or 1
    physical = psutil.cpu_count(logical=False) or logical
    return logical, physical


def threads_for_share(share: float, logical: int, physical: int) -> int:
    """Threads that use about ``share`` of the machine, never more than the physical cores."""
    return max(1, min(physical, round(logical * share)))


@dataclass(frozen=True)
class ResourcePlan:
    num_thread: int
    thread_source: str  # "share" (from SPIA_CPU_SHARE) or "fixed" (SPIA_CHAT_NUM_THREAD)
    cpu_share: float
    logical_cpus: int
    physical_cores: int
    gpu_default: int | None  # None = Ollama decides, 0 = CPU only
    keep_alive: str
    num_ctx: int
    doc_budget_chars: int

    @property
    def expected_cpu_percent(self) -> int:
        """CPU load the model can cause, as Task Manager counts it (all logical CPUs)."""
        return round(100 * self.num_thread / self.logical_cpus)


def make_plan(settings: Settings) -> ResourcePlan:
    logical, physical = cpu_counts()
    if settings.chat_num_thread is not None:
        threads, source = settings.chat_num_thread, "fixed"
    else:
        threads, source = threads_for_share(settings.cpu_share, logical, physical), "share"
    return ResourcePlan(
        num_thread=threads,
        thread_source=source,
        cpu_share=settings.cpu_share,
        logical_cpus=logical,
        physical_cores=physical,
        gpu_default=settings.chat_num_gpu_default,
        keep_alive=settings.chat_keep_alive,
        num_ctx=settings.chat_num_ctx,
        doc_budget_chars=settings.doc_budget_chars,
    )


# ---- live view for the Settings screen --------------------------------------------------


class PlanView(BaseModel):
    num_thread: int
    thread_source: str
    cpu_share: float
    expected_cpu_percent: int
    logical_cpus: int
    physical_cores: int
    placement: str  # "cpu", "gpu" or "auto"
    keep_alive: str
    num_ctx: int
    doc_budget_chars: int


class Usage(BaseModel):
    cpu_percent: float  # whole machine, all programs
    ram_total_bytes: int
    ram_available_bytes: int
    spia_rss_bytes: int  # this process (service + analysis), without the model


class ResourceReport(BaseModel):
    plan: PlanView
    usage: Usage
    loaded_models: list[LoadedModel]
    measured_utc: float


def plan_view(plan: ResourcePlan) -> PlanView:
    placement = {None: "auto", 0: "cpu"}.get(plan.gpu_default, "gpu")
    return PlanView(
        num_thread=plan.num_thread,
        thread_source=plan.thread_source,
        cpu_share=plan.cpu_share,
        expected_cpu_percent=plan.expected_cpu_percent,
        logical_cpus=plan.logical_cpus,
        physical_cores=plan.physical_cores,
        placement=placement,
        keep_alive=plan.keep_alive,
        num_ctx=plan.num_ctx,
        doc_budget_chars=plan.doc_budget_chars,
    )


def usage() -> Usage:
    mem = psutil.virtual_memory()
    return Usage(
        # interval=None: load since the previous call, so this never blocks the event loop
        cpu_percent=psutil.cpu_percent(interval=None),
        ram_total_bytes=mem.total,
        ram_available_bytes=mem.available,
        spia_rss_bytes=psutil.Process().memory_info().rss,
    )


def report(plan: ResourcePlan, loaded: list[LoadedModel]) -> ResourceReport:
    return ResourceReport(
        plan=plan_view(plan), usage=usage(), loaded_models=loaded, measured_utc=time.time()
    )
