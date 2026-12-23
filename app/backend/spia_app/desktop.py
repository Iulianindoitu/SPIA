"""Desktop shell: starts the local service in a background thread and opens a WebView2 window.

The shell is deliberately thin (ARCHITECTURE §2.1): the UI talks to the service only over
HTTP, so this module can be replaced by Tauri/Electron without touching the UI.

The executable has no console, so nothing here may fail silently: every start-up error ends
in a message box that names the technical log (stage 14).
"""

from __future__ import annotations

import json
import logging
import socket
import sys
import threading
import time
from pathlib import Path
from typing import Any

import httpx
import uvicorn
import webview

from spia_app import winshell
from spia_app.config import Settings, seed_policies
from spia_app.logs import setup_logging
from spia_app.main import create_app
from spia_app.security import new_token
from spia_app.services.notifier import Notifier
from spia_app.tokens import load_or_create_agent_token
from spia_core.policy import PolicyError

STARTUP_TIMEOUT_S = 15.0
NOTIFY_EVERY_S = 3.0
SHOW_TIMEOUT_S = 12.0  # a second start may find the first one still starting
WINDOW_SIZE = (1280, 820)
MIN_SIZE = (960, 640)
log = logging.getLogger(__name__)


class StartupError(Exception):
    """A start-up failure with a message for the user."""


def port_is_free(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((host, port))
        except OSError:
            return False
    return True


def open_socket(host: str, port: int) -> socket.socket:
    """The listening socket on ``port``, or on a free port if another program holds it.

    It is bound here and handed to uvicorn, so no other program can take the port between
    the check and the start.
    """
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    for candidate in (port, 0):
        sock = socket.socket(family, socket.SOCK_STREAM)
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):  # Windows: nobody can share the port
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            sock.bind((host, candidate))
        except OSError:
            sock.close()
            continue
        return sock
    raise StartupError("Nu există niciun port local liber.")


def wait_until_healthy(
    base_url: str, timeout_s: float = STARTUP_TIMEOUT_S, thread: threading.Thread | None = None
) -> bool:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if thread is not None and not thread.is_alive():
            return False  # the service stopped: no point in waiting
        try:
            if httpx.get(f"{base_url}/api/v1/health", timeout=1.0).status_code == 200:
                return True
        except httpx.HTTPError:
            pass
        time.sleep(0.1)
    return False


def token_script(token: str, base_url: str) -> str:
    """Hands the UI token to the page, and only to SPIA's own page.

    The pywebview ``js_api`` bridge builds its functions with ``new Function``, which the
    strict Content-Security-Policy forbids; ``run_js`` needs no eval.
    """
    return (
        f"if (window.location.origin === {json.dumps(base_url)}) {{"
        f" window.__spiaToken = {json.dumps(token)};"
        " window.dispatchEvent(new Event('spia:token')); }"
    )


def give_token(window: Any, token: str, base_url: str) -> None:
    """On every page load (a reload needs the token again)."""
    script = token_script(token, base_url)

    def on_loaded(*_: object) -> None:
        window.run_js(script)

    window.events.loaded += on_loaded


def open_screen(window: Any, target: str) -> None:
    """After a click on a notification: the window in front, at the right screen."""
    winshell.bring_to_front(int(window.native.Handle.ToInt64()))
    window.run_js(f"window.location.hash = {json.dumps(target)}")


def notify_loop(window: Any, notifier: Notifier, stop: threading.Event) -> None:
    """Windows notifications while SPIA is not the window in front. Never stops the app."""
    if not winshell.WINDOWS or not window.events.shown.wait(60):
        return
    try:
        hwnd = int(window.native.Handle.ToInt64())

        def on_click(target: str) -> None:  # run_js waits for the window's thread: not on it
            threading.Thread(target=open_screen, args=(window, target), daemon=True).start()

        notifications = winshell.Notifications(window.native, on_click)
    except Exception:
        log.exception("Windows notifications are not available")
        return
    while not stop.wait(NOTIFY_EVERY_S):
        try:
            if notice := notifier.poll(focused=winshell.is_foreground(hwnd)):
                notifications.show(*notice)
        except Exception:
            log.exception("notification failed")


def _window_size() -> tuple[int, int]:
    """The usual size, reduced on a small or strongly scaled screen so nothing is off it."""
    try:
        screen = webview.screens[0]
        return (
            max(MIN_SIZE[0], min(WINDOW_SIZE[0], int(screen.width))),
            max(MIN_SIZE[1], min(WINDOW_SIZE[1], int(screen.height) - 60)),  # taskbar
        )
    except Exception:
        log.exception("screen size unknown")
        return WINDOW_SIZE


def _run(settings: Settings, lock: winshell.InstanceLock) -> None:
    seed_policies(settings.policy_dir)  # installed app: editable copy in the data folder
    if not (settings.frontend_dist / "index.html").is_file():
        raise StartupError(
            "Lipsesc fișierele interfeței. Reinstalați SPIA (din surse: scripts/build-ui.ps1)."
        )
    usual_port = settings.port
    sock = open_socket(settings.host, usual_port)
    settings = settings.model_copy(update={"port": int(sock.getsockname()[1])})
    token = new_token()
    app = create_app(settings, token, agent_token=load_or_create_agent_token())
    if settings.port != usual_port:
        app.state.busy_port = usual_port
        log.warning("port %d is used by another program; using %d", usual_port, settings.port)

    server = uvicorn.Server(
        uvicorn.Config(
            app,
            log_config=None,  # our rotating file; uvicorn's own config needs a console
            log_level="warning",
            timeout_graceful_shutdown=2,
        )
    )
    thread = threading.Thread(
        target=server.run, kwargs={"sockets": [sock]}, name="spia-server", daemon=True
    )
    thread.start()
    stop = threading.Event()
    try:
        if not wait_until_healthy(settings.base_url, thread=thread):
            raise StartupError("Serviciul local SPIA nu a pornit.")
        width, height = _window_size()
        window = webview.create_window(
            "SPIA",
            settings.base_url,
            width=width,
            height=height,
            min_size=MIN_SIZE,
            text_select=True,  # answers can be copied; also avoids an inline <style>
        )
        if window is None:
            raise StartupError("Fereastra nu a putut fi creată.")
        native: Any = window
        give_token(window, token, settings.base_url)

        def show() -> None:
            native.events.shown.wait(30)
            winshell.bring_to_front(int(native.native.Handle.ToInt64()))

        lock.on_show_request(show)
        notifier = Notifier(app.state.insights, app.state.preferences)
        threading.Thread(
            target=notify_loop, args=(native, notifier, stop), name="spia-notify", daemon=True
        ).start()
        webview.start()
    finally:
        stop.set()
        server.should_exit = True
        thread.join(timeout=8)  # the closing checkpoint of the audit log is written here


def _fail(text: str, log_path: Path | None) -> None:
    where = f"\n\nJurnalul tehnic:\n{log_path}" if log_path else ""
    winshell.error_box("SPIA nu a pornit", text + where)
    sys.exit(1)


def main() -> None:
    log_path: Path | None = None
    try:
        settings = Settings()
        log_path = setup_logging(settings.data_dir)
        lock = winshell.InstanceLock(settings.data_dir)
        if not lock.acquire():
            if lock.ask_to_show(SHOW_TIMEOUT_S):
                return
            raise StartupError(
                "SPIA rulează deja, dar fereastra nu răspunde. Închideți procesul SPIA din "
                "Managerul de activități și porniți din nou aplicația."
            )
        _run(settings, lock)
    except StartupError as exc:
        log.error("start-up failed: %s", exc)
        _fail(str(exc), log_path)
    except PolicyError as exc:
        log.exception("invalid policy")
        _fail(f"Politica de protecție nu poate fi încărcată:\n{exc}", log_path)
    except Exception as exc:
        log.exception("start-up failed")
        _fail(f"Eroare neașteptată: {type(exc).__name__}.", log_path)


if __name__ == "__main__":
    main()
