"""Desktop shell: starts the local service in a background thread and opens a WebView2 window.

The shell is deliberately thin (ARCHITECTURE §2.1): the UI talks to the service only over
HTTP, so this module can be replaced by Tauri/Electron without touching the UI.
"""

from __future__ import annotations

import socket
import sys
import threading
import time

import httpx
import uvicorn
import webview

from spia_app.config import Settings, seed_policies
from spia_app.main import create_app
from spia_app.security import new_token
from spia_app.tokens import load_or_create_agent_token

STARTUP_TIMEOUT_S = 15.0


class JsApi:
    """Methods exposed to the UI as ``window.pywebview.api``."""

    def __init__(self, token: str) -> None:
        self._token = token

    def get_token(self) -> str:
        return self._token


def port_is_free(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((host, port))
        except OSError:
            return False
    return True


def wait_until_healthy(base_url: str, timeout_s: float = STARTUP_TIMEOUT_S) -> bool:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            if httpx.get(f"{base_url}/api/v1/health", timeout=1.0).status_code == 200:
                return True
        except httpx.HTTPError:
            pass
        time.sleep(0.1)
    return False


def main() -> None:
    settings = Settings()
    seed_policies(settings.policy_dir)  # installed app: editable copy in the data folder
    if not port_is_free(settings.host, settings.port):
        print(
            f"Portul {settings.port} este ocupat. Setați SPIA_PORT la un port liber.",
            file=sys.stderr,
        )
        sys.exit(2)
    if not (settings.frontend_dist / "index.html").is_file():
        print(
            "Interfața nu este construită. Rulați scripts/build-ui.ps1 "
            "sau folosiți scripts/dev.ps1.",
            file=sys.stderr,
        )
        sys.exit(2)

    token = new_token()
    app = create_app(settings, token, agent_token=load_or_create_agent_token())
    server = uvicorn.Server(
        uvicorn.Config(app, host=settings.host, port=settings.port, log_level="warning")
    )
    thread = threading.Thread(target=server.run, name="spia-server", daemon=True)
    thread.start()

    if not wait_until_healthy(settings.base_url):
        print("Serviciul local SPIA nu a pornit la timp.", file=sys.stderr)
        server.should_exit = True
        sys.exit(1)

    webview.create_window(
        "SPIA",
        settings.base_url,
        js_api=JsApi(token),
        width=1280,
        height=820,
        min_size=(960, 640),
    )
    try:
        webview.start()
    finally:
        server.should_exit = True
        thread.join(timeout=5)


if __name__ == "__main__":
    main()
