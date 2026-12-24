"""The audit log has one writer thread (stage 15): async code does not hold up the event loop
with it, and the chain keeps the order of the calls."""

from __future__ import annotations

import ast
import asyncio
import threading
from collections.abc import Iterator
from pathlib import Path

import pytest

import spia_app
from spia_app.storage.audit_repo import AuditLog
from spia_app.storage.db import make_engine, migrate
from spia_core.masking import Masker


@pytest.fixture
def log(tmp_path: Path) -> Iterator[AuditLog]:
    engine = make_engine(f"sqlite:///{(tmp_path / 'log.db').as_posix()}")
    migrate(engine)
    yield AuditLog(engine, Masker(b"k" * 32))
    engine.dispose()


def write(log: AuditLog, name: str) -> None:
    log.append(run_id="r", stage="x", type=name)


async def test_a_cancelled_caller_loses_neither_the_event_nor_its_place(log: AuditLog) -> None:
    gate = threading.Event()
    log._writer.submit(gate.wait, 10)  # the writer is busy: what follows waits in its queue
    first = asyncio.create_task(log.append_async(run_id="r", stage="x", type="first"))
    await asyncio.sleep(0)
    first.cancel()
    with pytest.raises(asyncio.CancelledError):
        await first
    later = asyncio.create_task(asyncio.to_thread(write, log, "second"))
    await asyncio.sleep(0.05)
    gate.set()
    await later
    assert [(e.run_seq, e.type) for e in log.events("r")] == [(1, "first"), (2, "second")]
    assert log.verify().ok


async def test_many_writers_make_one_intact_chain(log: AuditLog) -> None:
    async def run(name: str) -> None:
        for i in range(20):
            await log.append_async(run_id=name, stage="x", type=f"{i}")

    threads = [asyncio.to_thread(lambda: [write(log, f"{i}") for i in range(20)])]
    await asyncio.gather(*(run(f"run-{n}") for n in range(5)), *threads)
    for name in [*(f"run-{n}" for n in range(5)), "r"]:
        assert [(e.run_seq, e.type) for e in log.events(name)] == [
            (i + 1, f"{i}") for i in range(20)
        ]
    report = log.verify()
    assert report.ok and report.checked == 120


def _blocking_writes(node: ast.AST) -> Iterator[int]:
    """Lines of ``append(run_id=...)`` in an async function itself, not in a nested one (that
    runs in a thread), nor where the generator is being closed (nothing may be awaited there)."""
    for child in ast.iter_child_nodes(node):
        if isinstance(child, ast.FunctionDef | ast.AsyncFunctionDef | ast.Lambda):
            continue
        if isinstance(child, ast.ExceptHandler) and "GeneratorExit" in ast.dump(
            child.type or child
        ):
            continue
        if (
            isinstance(child, ast.Call)
            and isinstance(child.func, ast.Attribute)
            and child.func.attr == "append"
            and any(k.arg == "run_id" for k in child.keywords)
        ):
            yield child.lineno
        yield from _blocking_writes(child)


def test_no_async_function_waits_for_the_log() -> None:
    folder = Path(spia_app.__file__).parent
    found = [
        f"{path.relative_to(folder)}:{line}"
        for path in folder.rglob("*.py")
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8")))
        if isinstance(node, ast.AsyncFunctionDef)
        for line in _blocking_writes(node)
    ]
    assert found == []
