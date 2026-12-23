"""Policy editor (RF29, RNF25): edit the YAML files, validated before they are saved.

A change is checked in a scratch copy of the whole policy folder, so a rule file that breaks
any profile is refused, with the file and line of the first error. Saving keeps the previous
version under ``policies/.history``, refuses to overwrite a file someone else changed in the
meantime (SHA-256 of the version the editor started from), and reloads the active profile:
the new rules apply at once, without a restart (RF12).
"""

from __future__ import annotations

import hashlib
import shutil
import tempfile
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel

from spia_app.services.protection import PROFILES, Protection
from spia_core.policy import PolicyError, load_policy

# Only these files can be edited; anything else (paths, other folders) is refused.
EDITABLE = (
    "balanced.yaml",
    "permissive.yaml",
    "strict.yaml",
    "rules/core.yaml",
    "tools.yaml",
)
MAX_BYTES = 512 * 1024


class PolicyFile(BaseModel):
    name: str
    content: str
    sha256: str


class ValidationIssue(BaseModel):
    file: str | None
    line: int | None
    message: str


class ValidationResult(BaseModel):
    ok: bool
    issues: list[ValidationIssue]
    profiles: dict[str, str]  # profile -> version, for the profiles that load


class StaleFile(Exception):
    """The file changed since the editor opened it."""


class UnknownFile(Exception):
    pass


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class PolicyEditor:
    def __init__(self, protection: Protection) -> None:
        self.protection = protection

    @property
    def folder(self) -> Path:
        return self.protection.settings.policy_dir

    def _path(self, name: str) -> Path:
        if name not in EDITABLE:
            raise UnknownFile(name)
        return self.folder / name

    def files(self) -> list[PolicyFile]:
        out = []
        for name in EDITABLE:
            path = self._path(name)
            if path.is_file():
                text = path.read_text(encoding="utf-8")
                out.append(PolicyFile(name=name, content=text, sha256=_sha(text)))
        return out

    def validate(self, name: str, content: str) -> ValidationResult:
        self._path(name)
        if len(content.encode("utf-8")) > MAX_BYTES:
            return ValidationResult(
                ok=False,
                issues=[ValidationIssue(file=name, line=None, message="file too large")],
                profiles={},
            )
        with tempfile.TemporaryDirectory(prefix="spia-policy-") as tmp:
            # Resolved, as in the errors: %TEMP% may be a short name (C:\Users\RUNNER~1).
            scratch = Path(tmp).resolve() / "policies"
            shutil.copytree(self.folder, scratch, ignore=shutil.ignore_patterns(".history"))
            (scratch / name).write_text(content, encoding="utf-8")
            issues: list[ValidationIssue] = []
            versions: dict[str, str] = {}
            for profile in PROFILES:
                try:
                    versions[profile] = load_policy(scratch / f"{profile}.yaml").version
                except PolicyError as exc:
                    where = exc.file.relative_to(scratch).as_posix() if exc.file else None
                    text = str(exc)
                    prefix = f"{exc.file.name}:{exc.line}: " if exc.file and exc.line else ""
                    message = text.removeprefix(prefix).removeprefix(
                        f"{exc.file.name}: " if exc.file else ""
                    )
                    issue = ValidationIssue(file=where, line=exc.line, message=message)
                    if issue not in issues:
                        issues.append(issue)
        return ValidationResult(ok=not issues, issues=issues, profiles=versions)

    def save(self, name: str, content: str, base_sha256: str) -> ValidationResult:
        path = self._path(name)
        current = path.read_text(encoding="utf-8") if path.is_file() else ""
        if _sha(current) != base_sha256:
            raise StaleFile(name)
        result = self.validate(name, content)
        if not result.ok:
            return result  # RF29: nothing is written while there are errors
        history = self.folder / ".history"
        history.mkdir(exist_ok=True)
        stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
        backup = history / f"{name.replace('/', '__')}.{stamp}.yaml"
        backup.write_text(current, encoding="utf-8")
        path.write_text(content, encoding="utf-8")
        # Reload the active profile so the edit applies at once (RF12).
        self.protection.activate(self.protection.profile)
        return result
