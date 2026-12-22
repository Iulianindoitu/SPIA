"""Desktop shell (stage 14.5): nothing fails silently, one instance, a free port."""

from __future__ import annotations

import logging
import socket
import subprocess
import sys
import textwrap
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace

import pytest

from spia_app import desktop, winshell
from spia_app.logs import setup_logging
from spia_core.policy import PolicyError

windows_only = pytest.mark.skipif(sys.platform != "win32", reason="Windows desktop shell")


@pytest.fixture(autouse=True)
def restore_logging() -> Iterator[None]:
    root = logging.getLogger()
    before, level, hook = list(root.handlers), root.level, sys.excepthook
    yield
    for h in [h for h in root.handlers if h not in before]:
        root.removeHandler(h)
        h.close()
    root.setLevel(level)
    sys.excepthook = hook


@pytest.fixture
def boxes(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> list[str]:
    shown: list[str] = []
    monkeypatch.setattr(winshell, "error_box", lambda title, text: shown.append(text))
    monkeypatch.setenv("SPIA_DATA_DIR", str(tmp_path / "data"))
    return shown


def test_a_busy_port_is_replaced_by_a_free_one() -> None:
    with socket.socket() as other:
        other.bind(("127.0.0.1", 0))
        other.listen()
        busy = other.getsockname()[1]
        with desktop.open_socket("127.0.0.1", busy) as sock:
            assert sock.getsockname()[1] not in (0, busy)
    with desktop.open_socket("127.0.0.1", busy) as sock:
        assert sock.getsockname()[1] == busy


def test_missing_interface_shows_a_message(
    boxes: list[str], monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("SPIA_FRONTEND_DIST", str(tmp_path / "nothing"))
    with pytest.raises(SystemExit):
        desktop.main()
    assert "interfeței" in boxes[0] and "spia.log" in boxes[0]


@pytest.mark.parametrize(
    ("error", "expected"),
    [(PolicyError("balanced.yaml:3: bad"), "balanced.yaml:3"), (RuntimeError("x"), "RuntimeError")],
)
def test_any_start_up_error_shows_a_message(
    boxes: list[str], monkeypatch: pytest.MonkeyPatch, error: Exception, expected: str
) -> None:
    def fail(*_: object) -> None:
        raise error

    monkeypatch.setattr(desktop, "_run", fail)
    with pytest.raises(SystemExit):
        desktop.main()
    assert expected in boxes[0]


def test_invalid_settings_show_a_message(boxes: list[str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SPIA_PORT", "abc")
    with pytest.raises(SystemExit):
        desktop.main()
    assert boxes


@windows_only
def test_second_start_shows_the_first_window(tmp_path: Path) -> None:
    script = tmp_path / "first.py"
    script.write_text(
        textwrap.dedent(
            """
            import sys
            from pathlib import Path
            from spia_app.winshell import InstanceLock
            lock = InstanceLock(Path(sys.argv[1]))
            assert lock.acquire()
            lock.on_show_request(lambda: print("shown", flush=True))
            print("ready", flush=True)
            sys.stdin.readline()
            """
        ),
        encoding="utf-8",
    )
    first = subprocess.Popen(  # noqa: S603 - our own script
        [sys.executable, str(script), str(tmp_path)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    assert first.stdout and first.stdin
    try:
        assert first.stdout.readline().strip() == "ready"
        second = winshell.InstanceLock(tmp_path)
        assert not second.acquire()
        assert second.ask_to_show(5)
        assert first.stdout.readline().strip() == "shown"
        other = winshell.InstanceLock(tmp_path / "other")  # another data folder: its own app
        assert other.acquire()
        other.release()
    finally:
        first.communicate("\n", timeout=10)
    again = winshell.InstanceLock(tmp_path)
    assert again.acquire()  # free again after the first one ended
    again.release()


@windows_only
def test_a_hung_first_instance_is_reported(
    boxes: list[str], monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    lock = winshell.InstanceLock(tmp_path / "data")
    assert lock.acquire()
    monkeypatch.setattr(desktop, "SHOW_TIMEOUT_S", 0.1)
    try:
        with pytest.raises(SystemExit):
            desktop.main()
    finally:
        lock.release()
    assert "rulează deja" in boxes[0]


def test_the_token_goes_only_to_the_page_of_spia() -> None:
    sent: list[str] = []

    class Event:
        def __init__(self) -> None:
            self.handlers: list[object] = []

        def __iadd__(self, handler: object) -> Event:
            self.handlers.append(handler)
            return self

    window = SimpleNamespace(events=SimpleNamespace(loaded=Event()), run_js=sent.append)
    desktop.give_token(window, "SECRET", "http://127.0.0.1:8765")
    window.events.loaded.handlers[0]()
    assert sent[0].startswith('if (window.location.origin === "http://127.0.0.1:8765")')
    assert "eval" not in sent[0]


def test_the_technical_log_has_no_message_content(tmp_path: Path) -> None:
    path = setup_logging(tmp_path)
    secret = "IBAN-ul meu este MD24AG000225100013104168"
    try:
        raise ValueError(f"[parameters: ({secret!r})]")
    except ValueError:
        logging.getLogger("spia_app.x").exception("saving failed")
        logging.getLogger("asyncio").error(f"Task exception\nfuture: {secret}")
        logging.getLogger("lib").error("bad input: %s", secret)
    text = path.read_text(encoding="utf-8")
    assert "MD24" not in text
    assert "saving failed" in text and "ValueError" in text and "test_desktop.py" in text
    assert "bad input: %s" in text
