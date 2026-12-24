"""The protection in force: active policy profile, analysis pipeline and ToolGuard.

RF12: a profile is loaded and validated before it replaces the current one; an invalid
profile is refused and the previous one stays in force. RF14: permissive / balanced / strict.
The S2 classifier is plugged in when it is loaded (stage 5).
"""

from __future__ import annotations

import threading
from collections.abc import Callable
from pathlib import Path
from typing import Literal

from spia_app.config import Settings
from spia_core.contracts import Verdict
from spia_core.detectors.classifier import Scorer
from spia_core.detectors.judge import Judge
from spia_core.pipeline import DetectorSet, Pipeline, make_detectors
from spia_core.policy import Policy, PolicyError, ToolPolicy, load_policy
from spia_core.toolguard import ToolGuard

Profile = Literal["permissive", "balanced", "strict"]
PROFILES: tuple[Profile, ...] = ("permissive", "balanced", "strict")

# A profile without a tool file declares no tool: every call is refused (RNF14).
NO_TOOLS = ToolPolicy.model_validate(
    {
        "tools": [],
        "decisions": {
            risk: {"clean": Verdict.BLOCK, "untrusted": Verdict.BLOCK, "suspicious": Verdict.BLOCK}
            for risk in ("read", "write", "external")
        },
    }
)


class Protection:
    def __init__(
        self, settings: Settings, profile: Profile | None = None, judge: Judge | None = None
    ) -> None:
        self.settings = settings
        self.judge = judge  # S3, used when the active profile enables it (CM-01)
        self.profile: Profile = profile or self._saved_profile() or settings.policy_profile
        try:
            self.policy: Policy = load_policy(self.path(self.profile))
        except PolicyError:
            if profile is not None or self.profile == settings.policy_profile:
                raise  # an unusable configured policy stops the start-up (RF12)
            self.profile = settings.policy_profile  # a stale saved choice: back to default
            self.policy = load_policy(self.path(self.profile))
        self.scorer: Scorer | None = None
        self._checked: tuple[object, dict[Profile, Policy | PolicyError]] | None = None
        self._check_lock = threading.Lock()
        self._listeners: list[Callable[[Protection], None]] = []
        self._rebuild()

    def path(self, profile: str) -> Path:
        return self.settings.policy_dir / f"{profile}.yaml"

    def _state_file(self) -> Path:
        return self.settings.data_dir / "active_profile.txt"

    def _saved_profile(self) -> Profile | None:
        try:
            value = self._state_file().read_text(encoding="utf-8").strip()
        except OSError:
            return None
        for profile in PROFILES:
            if value == profile:
                return profile
        return None

    def _rebuild(self) -> None:
        use: DetectorSet = "s1+s2" if self.scorer is not None else "s1"
        self.pipeline = Pipeline(
            self.policy, make_detectors(self.policy, self.scorer, use), judge=self.judge
        )
        self.toolguard = ToolGuard(
            self.policy.tools or NO_TOOLS, self.policy.version, self.pipeline.analyze
        )
        for listener in self._listeners:
            listener(self)

    def on_change(self, listener: Callable[[Protection], None]) -> None:
        self._listeners.append(listener)
        listener(self)

    def set_scorer(self, scorer: Scorer | None) -> None:
        self.scorer = scorer
        self._rebuild()

    def validate(self, profile: str) -> Policy:
        """Load a profile without activating it; raises PolicyError with file and line."""
        if profile not in PROFILES:
            raise PolicyError(f"unknown profile {profile!r}")
        return load_policy(self.path(profile))

    def profiles(self) -> dict[Profile, Policy | PolicyError]:
        """Every profile as it is on disk, or why it cannot be used. For the screens, which ask
        often: the files are read again only when one of them changed. ``activate`` never uses
        this, it always loads the files itself."""
        folder = self.settings.policy_dir
        files = [*folder.glob("*.yaml"), *(folder / "rules").rglob("*.yaml")]
        stamp = sorted((str(p), p.stat().st_mtime_ns, p.stat().st_size) for p in files)
        with self._check_lock:
            if self._checked is None or self._checked[0] != stamp:
                found: dict[Profile, Policy | PolicyError] = {}
                for name in PROFILES:
                    try:
                        found[name] = self.validate(name)
                    except PolicyError as exc:
                        found[name] = exc
                self._checked = (stamp, found)
            return self._checked[1]

    def activate(self, profile: Profile) -> Policy:
        policy = self.validate(profile)  # raises: the current policy stays (RF12)
        self.policy, self.profile = policy, profile
        self._rebuild()
        try:
            self.settings.data_dir.mkdir(parents=True, exist_ok=True)
            self._state_file().write_text(profile, encoding="utf-8")
        except OSError:
            pass  # the choice still applies until the next start
        return policy
