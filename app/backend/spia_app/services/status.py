"""The one source of truth for "is SPIA protecting right now?" (sidebar, chat, tray).

Four levels, from best to worst; the worst one that applies is shown:

* ``protected``         S1 + S2 active, nothing bypassed;
* ``reduced``           S2 is missing, loading or failed: only the rules work;
* ``chat_unprotected``  the chat's protection is OFF (shadow mode, CM-03);
* ``off``               demonstration mode: agents are not protected.

The chat switch is kept in memory only: every start begins with the protection ON.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from spia_app.services.classifier import ClassifierManager, State
from spia_app.services.demo_mode import DemoMode
from spia_app.services.protection import Protection
from spia_app.storage.audit_repo import AuditLog

Level = Literal["protected", "reduced", "chat_unprotected", "off"]


class ProtectionStatus(BaseModel):
    level: Level
    issues: list[Level]  # everything that applies, the worst first (empty = protected)
    profile: str
    policy_version: str
    s2_active: bool
    s2_state: State
    chat_protected: bool
    demo_active: bool
    demo_until_utc: str | None = None


class ProtectionMonitor:
    def __init__(
        self,
        protection: Protection,
        classifier: ClassifierManager,
        demo_mode: DemoMode,
        audit: AuditLog,
    ) -> None:
        self._protection = protection
        self._classifier = classifier
        self._demo = demo_mode
        self._audit = audit
        self._chat_protected = True

    def set_chat(self, on: bool) -> ProtectionStatus:
        if on != self._chat_protected:
            self._chat_protected = on
            self._audit.append(
                run_id=None,
                stage="admin",
                type="chat_protection_on" if on else "chat_protection_off",
                payload={"by": "admin"},
            )
        return self.status()

    def status(self) -> ProtectionStatus:
        demo = self._demo.status()
        # What the pipeline in force really uses, not what the loader reports.
        s2_active = self._protection.scorer is not None
        issues: list[Level] = []
        if demo.active:
            issues.append("off")
        if not self._chat_protected:
            issues.append("chat_unprotected")
        if not s2_active:
            issues.append("reduced")
        return ProtectionStatus(
            level=issues[0] if issues else "protected",
            issues=issues,
            profile=self._protection.profile,
            policy_version=self._protection.policy.version,
            s2_active=s2_active,
            s2_state=self._classifier.state,
            chat_protected=self._chat_protected,
            demo_active=demo.active,
            demo_until_utc=demo.until_utc,
        )
