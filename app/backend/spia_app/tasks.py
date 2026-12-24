"""Blocking work called from ``async`` code."""

from __future__ import annotations

import asyncio
from collections.abc import Callable


async def to_the_end[T](work: Callable[[], T]) -> T:
    """Run ``work`` in a thread, off the event loop. If the caller is cancelled (the client
    disconnected), only the waiting stops: ``work`` still ends, so a decision is never saved
    without its entry in the log."""
    return await asyncio.shield(asyncio.get_running_loop().run_in_executor(None, work))
