"""The few Windows calls the desktop shell needs (RNF30: OS code stays in one place).

One instance per data folder: two processes writing the same audit log would fork its hash
chain. A named mutex marks the running instance; a second start signals a named event, and the
first one brings its window to the front and confirms through another event.
On other systems every function is a harmless no-op.
"""

from __future__ import annotations

import ctypes
import hashlib
import sys
import threading
from collections.abc import Callable
from importlib import import_module
from pathlib import Path
from typing import Any

WINDOWS = sys.platform == "win32"
_ALREADY_EXISTS = 183
_INFINITE = 0xFFFFFFFF
_SW_RESTORE = 9
_MB_ERROR = 0x10 | 0x10000 | 0x40000  # icon, foreground, topmost


def _dll(name: str) -> Any:
    lib = ctypes.WinDLL(name, use_last_error=True)  # type: ignore[attr-defined,unused-ignore]
    for fn in ("CreateMutexW", "CreateEventW"):
        if name == "kernel32":
            getattr(lib, fn).restype = ctypes.c_void_p
    return lib


class InstanceLock:
    def __init__(self, data_dir: Path) -> None:
        digest = hashlib.sha256(str(data_dir.resolve()).lower().encode()).hexdigest()[:24]
        self._name = f"Local\\SPIA-{digest}"
        self._mutex: Any = None
        self._show: Any = None
        self._shown: Any = None

    def _events(self) -> None:
        k32 = _dll("kernel32")  # auto-reset events, initially not signalled
        self._show = k32.CreateEventW(None, False, False, f"{self._name}-show")
        self._shown = k32.CreateEventW(None, False, False, f"{self._name}-shown")

    def acquire(self) -> bool:
        """True if this is the only instance; the lock ends with the process."""
        if not WINDOWS:
            return True
        k32 = _dll("kernel32")
        handle = k32.CreateMutexW(None, False, self._name)
        exists = ctypes.get_last_error() == _ALREADY_EXISTS  # type: ignore[attr-defined,unused-ignore]
        if exists or not handle:
            if handle:
                k32.CloseHandle(ctypes.c_void_p(handle))
            return False
        self._mutex = handle
        self._events()
        return True

    def release(self) -> None:
        if self._mutex:
            _dll("kernel32").CloseHandle(ctypes.c_void_p(self._mutex))
            self._mutex = None

    def ask_to_show(self, timeout_s: float) -> bool:
        """Second start: ask the running instance to show itself; False if it did not."""
        if not WINDOWS:
            return False
        self._events()
        # Windows lets only the process the user just started give the foreground away.
        _dll("user32").AllowSetForegroundWindow(-1)
        k32 = _dll("kernel32")
        k32.SetEvent(ctypes.c_void_p(self._show))
        return bool(
            k32.WaitForSingleObject(ctypes.c_void_p(self._shown), int(timeout_s * 1000)) == 0
        )

    def on_show_request(self, show: Callable[[], None]) -> None:
        """First instance: call ``show`` whenever another start asks for the window."""
        if not WINDOWS:
            return

        def loop() -> None:
            k32 = _dll("kernel32")
            while k32.WaitForSingleObject(ctypes.c_void_p(self._show), _INFINITE) == 0:
                show()
                k32.SetEvent(ctypes.c_void_p(self._shown))

        threading.Thread(target=loop, name="spia-show", daemon=True).start()


def bring_to_front(hwnd: int) -> None:
    if WINDOWS:
        user32 = _dll("user32")
        handle = ctypes.c_void_p(hwnd)
        if user32.IsIconic(handle):
            user32.ShowWindow(handle, _SW_RESTORE)
        user32.SetForegroundWindow(handle)


def error_box(title: str, text: str) -> None:
    """The executable has no console: a start-up failure must be visible (stage 14)."""
    if WINDOWS:
        _dll("user32").MessageBoxW(None, text, title, _MB_ERROR)
    else:
        print(f"{title}\n{text}", file=sys.stderr)


def is_foreground(hwnd: int) -> bool:
    if not WINDOWS:
        return True
    user32 = _dll("user32")
    user32.GetForegroundWindow.restype = ctypes.c_void_p
    return bool(user32.GetForegroundWindow() == hwnd)


class Notifications:
    """Windows notifications through the .NET NotifyIcon, which pywebview already loads.
    The icon is in the tray only while a notification is shown."""

    def __init__(self, form: Any, on_click: Callable[[str], None]) -> None:
        # pythonnet, a dependency of pywebview on Windows; it makes .NET importable
        import_module("clr").AddReference("System.Windows.Forms")
        action = import_module("System").Action
        forms = import_module("System.Windows.Forms")

        self._form, self._action, self._icon_kind = form, action, forms.ToolTipIcon.Info
        self._target = ""

        def create() -> None:  # on the thread of the window, which has a message loop
            icon = forms.NotifyIcon()
            icon.Icon = form.Icon
            icon.Text = "SPIA"

            def clicked(*_: object) -> None:
                icon.Visible = False
                on_click(self._target)

            icon.BalloonTipClicked += clicked
            icon.Click += clicked
            icon.BalloonTipClosed += lambda *_: setattr(icon, "Visible", False)
            form.FormClosed += lambda *_: icon.Dispose()
            self._icon = icon

        form.Invoke(action(create))

    def show(self, title: str, text: str, target: str) -> None:
        def run() -> None:
            self._target = target
            self._icon.Visible = True
            self._icon.ShowBalloonTip(8000, title, text, self._icon_kind)

        self._form.BeginInvoke(self._action(run))
