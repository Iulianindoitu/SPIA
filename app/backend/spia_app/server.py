"""Run the local SPIA service without the desktop window (development mode).

The UI token is read from ``SPIA_UI_TOKEN`` so the Vite dev proxy can attach it;
if it is missing, a fresh token is generated and printed once.
"""

from __future__ import annotations

import os
import sys

import uvicorn

from spia_app.config import Settings
from spia_app.main import create_app
from spia_app.security import new_token
from spia_app.winshell import InstanceLock


def main() -> None:
    settings = Settings()
    lock = InstanceLock(settings.data_dir)
    if not lock.acquire():  # two writers would fork the audit chain
        print(f"SPIA already uses the data folder {settings.data_dir}", file=sys.stderr)
        sys.exit(2)
    token = os.environ.get("SPIA_UI_TOKEN") or new_token()
    if "SPIA_UI_TOKEN" not in os.environ:
        print(f"SPIA_UI_TOKEN={token}", file=sys.stderr)
    app = create_app(settings, token)
    uvicorn.run(
        app,
        host=settings.host,
        port=settings.port,
        log_level="info",
        timeout_graceful_shutdown=2,  # an open page holds its stream (GET /events)
    )


if __name__ == "__main__":
    main()
