"""What deserves a Windows notification: a call waiting for approval, a blocked attack, an
error of a model provider. Read from the audit log, so it does not depend on which screen is
open. The text never contains the content of a message.
"""

from __future__ import annotations

from collections import Counter
from typing import Literal, NamedTuple

from spia_app.services.insights import InsightsService
from spia_app.services.preferences import PreferenceStore

Kind = Literal["approval", "block", "provider"]


class Notice(NamedTuple):
    title: str
    text: str
    hash: str  # the screen a click opens


TARGET: dict[Kind, str] = {
    "approval": "#/approvals",
    "block": "#/audit",
    "provider": "#/settings/providers",
}
TEXT: dict[str, dict[Kind, tuple[str, str]]] = {
    "ro": {
        "approval": ("Aprobare în așteptare", "Apeluri de unelte care așteaptă decizia ta: {n}."),
        "block": ("SPIA a blocat un atac", "Decizii BLOCK noi: {n}. Detaliile sunt în jurnal."),
        "provider": ("Eroare la furnizorul AI", "Modelul nu a răspuns. Verifică furnizorul."),
    },
    "en": {
        "approval": ("Approval needed", "Tool calls waiting for your decision: {n}."),
        "block": ("SPIA blocked an attack", "New BLOCK decisions: {n}. See the log for details."),
        "provider": ("AI provider error", "The model did not answer. Check the provider."),
    },
}


def kind_of(stage: str, type_: str, payload: dict[str, object]) -> Kind | None:
    if type_ == "tool_call" and payload.get("state") == "pending":
        return "approval"
    if type_ in ("decision", "tool_call") and payload.get("verdict") == "BLOCK":
        return "block"
    if stage == "model" and type_ == "error":
        return "provider"
    return None


class Notifier:
    def __init__(self, insights: InsightsService, preferences: PreferenceStore) -> None:
        self._insights = insights
        self._preferences = preferences
        self._last = insights.last_seq()  # only what happens from now on
        self._waiting: Counter[Kind] = Counter()

    def poll(self, *, focused: bool) -> Notice | None:
        """The next notification to show, one at a time. With the window in front, SPIA itself
        shows what happens, so nothing is kept for later."""
        events = self._insights.after(self._last)
        if events:
            self._last = events[-1].seq
        ui = self._preferences.value.ui
        if focused or ui.notifications == "off":
            self._waiting.clear()
            return None
        self._waiting.update(
            k for e in events if (k := kind_of(e.stage, e.type, e.payload)) is not None
        )
        order: tuple[Kind, ...] = ("approval", "block", "provider")
        for kind in order:
            if n := self._waiting.pop(kind, 0):
                title, text = TEXT[ui.language or "ro"][kind]
                return Notice(title, text.format(n=n), TARGET[kind])
        return None
