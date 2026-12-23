"""User preferences that survive a restart: the first-run guide and the default chat model.

Stored as a small JSON file in the data folder (no secrets, RNF12). A broken or missing
file means "no preferences": the configured defaults apply.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ValidationError

from spia_app.config import Settings


class UiPreferences(BaseModel):
    """Look and habits of the interface; None = never chosen. The window itself keeps nothing
    between starts (pywebview runs in private mode)."""

    theme: Literal["light", "dark"] | None = None
    language: Literal["ro", "en"] | None = None
    accent: Literal["blue", "teal", "indigo"] | None = None
    sidebar: Literal["expanded", "collapsed"] | None = None
    zoom: Literal["90", "100", "110", "125"] | None = None  # percent
    notifications: Literal["on", "off"] | None = None  # Windows notifications; None = on
    updates: Literal["on", "off"] | None = None  # look for a new version at start; None = off


class Preferences(BaseModel):
    onboarded: bool = False
    chat_model: str | None = None  # chosen in the first-run guide; overrides the setting
    ui: UiPreferences = UiPreferences()


class PreferenceStore:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._lock = threading.RLock()  # two choices saved at once share one temporary file
        self.value = self._load()

    @property
    def path(self) -> Path:
        return self._settings.data_dir / "preferences.json"

    def _load(self) -> Preferences:
        try:
            return Preferences.model_validate_json(self.path.read_text(encoding="utf-8"))
        except (OSError, ValidationError, ValueError):
            return Preferences()

    def save(self, **changes: object) -> Preferences:
        with self._lock:
            self.value = self.value.model_copy(update=changes)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.value.model_dump(), indent=2), encoding="utf-8")
            os.replace(tmp, self.path)  # atomic: a crash never leaves half a file
            return self.value

    def save_ui(self, changes: dict[str, object]) -> UiPreferences:
        with self._lock:
            return self.save(ui=self.value.ui.model_copy(update=changes)).ui

    @property
    def chat_model(self) -> str:
        """The model of new conversations: the user's choice, else the configured default."""
        return self.value.chat_model or self._settings.chat_model
