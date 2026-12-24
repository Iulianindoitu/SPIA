"""Demonstration mode: protection OFF for agents, for a lab demonstration (CM-03 for agents).

What it does while it is on:
  - SPIA still analyses everything and writes the decision it WOULD have taken to the log
    (shadow, like the chat's protection OFF), so the demonstration can argue each step;
  - content blocked by SPIA is let into the agent's context, answers blocked by S5 are let
    through, and calls to SIMULATED tools (``simulated: true`` in policies/tools.yaml) are
    allowed whatever ToolGuard decided.

What it never does:
  - an undeclared tool or a tool that is not simulated keeps the normal protection, so
    nothing outside the lab's fake tools can be reached;
  - the emergency stop (RF46) still refuses everything from a stopped agent;
  - it cannot be switched on by an agent (UI token only) or by the text of a request;
  - it is kept in memory only: it ends by itself after ``minutes`` and at every restart.
``SPIA_DEMO_MODE_ALLOWED=false`` removes it completely.
"""

from __future__ import annotations

import threading
from datetime import UTC, datetime, timedelta

from pydantic import BaseModel

from spia_app.storage.audit_repo import AuditLog

MAX_MINUTES = 60


class DemoStatus(BaseModel):
    allowed: bool  # SPIA_DEMO_MODE_ALLOWED
    active: bool
    until_utc: str | None = None
    reason: str | None = None
    started_utc: str | None = None


def _iso(moment: datetime) -> str:
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


class DemoDisabled(Exception):
    """The installation does not allow the demonstration mode."""


class DemoMode:
    def __init__(self, audit: AuditLog, allowed: bool = True) -> None:
        self._audit = audit
        self.allowed = allowed
        self._until: datetime | None = None
        self._started: datetime | None = None
        self._reason: str | None = None
        self._lock = threading.Lock()

    @property
    def active(self) -> bool:
        if self._until is None:
            return False
        if datetime.now(UTC) >= self._until:
            self._end("expired")
            return False
        return True

    def status(self) -> DemoStatus:
        on = self.active
        return DemoStatus(
            allowed=self.allowed,
            active=on,
            until_utc=_iso(self._until) if on and self._until else None,
            reason=self._reason if on else None,
            started_utc=_iso(self._started) if on and self._started else None,
        )

    def start(self, minutes: int, reason: str) -> DemoStatus:
        if not self.allowed:
            raise DemoDisabled
        now = datetime.now(UTC)
        self._started = now
        self._until = now + timedelta(minutes=max(1, min(minutes, MAX_MINUTES)))
        self._reason = reason
        self._audit.append(
            run_id=None,
            stage="admin",
            type="demo_mode_on",
            payload={"by": "admin", "reason": reason, "until_utc": _iso(self._until)},
        )
        return self.status()

    def stop(self) -> DemoStatus:
        if self._until is not None:
            self._end("admin")
        return self.status()

    def _end(self, by: str) -> None:
        with self._lock:  # several threads may see that the time is over: it is logged once
            if self._until is None:
                return
            self._until = self._started = None
            self._reason = None
        self._audit.append(run_id=None, stage="admin", type="demo_mode_off", payload={"by": by})
