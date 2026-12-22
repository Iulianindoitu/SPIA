"""Technical log: ``data_dir/logs/spia.log``, rotating, WITHOUT message contents.

Exception texts can carry user data (a database error lists its parameters, a validation error
quotes the input), so for exceptions only the type and the code locations are written. The
text is kept only for types whose message is about configuration, not about content.
"""

from __future__ import annotations

import logging
import sys
import threading
import traceback
from logging.handlers import RotatingFileHandler
from pathlib import Path
from types import TracebackType

from spia_core.policy import PolicyError

LOG_FILE = "spia.log"
MAX_BYTES = 1_000_000
BACKUPS = 3
_SAFE = (PolicyError, OSError)
_OWN = ("spia_app", "uvicorn")

ExcInfo = tuple[type[BaseException], BaseException, TracebackType | None] | tuple[None, None, None]


class ContentFreeFormatter(logging.Formatter):
    def __init__(self) -> None:
        super().__init__("%(asctime)s %(levelname)s %(name)s: %(message)s")

    def format(self, record: logging.LogRecord) -> str:
        # A copy: other handlers must see the original record.
        clean = logging.makeLogRecord(record.__dict__)
        if not record.name.startswith(_OWN):
            # Libraries: the constant template only. asyncio puts the repr of the exception on
            # the following lines, so only the first line is kept.
            clean.msg = str(record.msg).split("\n", 1)[0][:200]
            clean.args = None
        clean.exc_text = None  # never the text cached by another formatter
        return super().format(clean)

    def formatException(self, ei: ExcInfo) -> str:
        lines: list[str] = []
        exc: BaseException | None = ei[1]
        while exc is not None:
            detail = f": {exc}" if isinstance(exc, _SAFE) else ""
            lines.append(f"{type(exc).__module__}.{type(exc).__qualname__}{detail}")
            lines += [
                f"  {frame.filename}:{frame.lineno} in {frame.name}"
                for frame in traceback.extract_tb(exc.__traceback__)
            ]
            exc = exc.__cause__ or exc.__context__
            if exc is not None:
                lines.append("caused by")
        return "\n".join(lines)


def setup_logging(data_dir: Path) -> Path:
    """Send warnings and errors of the whole process to the rotating file; returns its path."""
    path = data_dir / "logs" / LOG_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    handler = RotatingFileHandler(
        path, maxBytes=MAX_BYTES, backupCount=BACKUPS, encoding="utf-8", delay=True
    )
    handler.setFormatter(ContentFreeFormatter())
    root = logging.getLogger()
    for old in [h for h in root.handlers if isinstance(h, RotatingFileHandler)]:
        root.removeHandler(old)
        old.close()
    root.addHandler(handler)
    root.setLevel(logging.WARNING)
    logging.getLogger("spia_app").setLevel(logging.INFO)

    log = logging.getLogger("spia_app")

    def on_error(kind: type[BaseException], exc: BaseException, tb: TracebackType | None) -> None:
        log.critical("unhandled error", exc_info=(kind, exc, tb))

    def on_thread_error(args: threading.ExceptHookArgs) -> None:
        if args.exc_value is not None:
            on_error(args.exc_type, args.exc_value, args.exc_traceback)

    sys.excepthook = on_error
    threading.excepthook = on_thread_error
    return path
