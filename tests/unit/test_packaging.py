"""Installed application: the shipped policies are copied once to an editable folder."""

from __future__ import annotations

from pathlib import Path

import pytest

from spia_app.config import BUNDLED_POLICY_DIR, Settings, seed_policies


def test_policies_are_copied_once_and_never_overwritten(tmp_path: Path) -> None:
    target = tmp_path / "policies"
    seed_policies(target)
    assert (target / "balanced.yaml").is_file() and (target / "rules" / "core.yaml").is_file()

    edited = target / "balanced.yaml"
    edited.write_text("# edited by the user\n", encoding="utf-8")
    seed_policies(target)
    assert edited.read_text(encoding="utf-8") == "# edited by the user\n"


def test_the_source_tree_uses_the_repository_policies(tmp_path: Path) -> None:
    seed_policies(BUNDLED_POLICY_DIR)  # no copy onto itself
    assert (BUNDLED_POLICY_DIR / "balanced.yaml").is_file()


def test_installed_app_keeps_policies_in_its_data_folder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from spia_app import config

    monkeypatch.setattr(config, "FROZEN", True)
    settings = config.Settings(data_dir=tmp_path, secrets="memory")
    assert settings.policy_dir == tmp_path / "policies"
    explicit = config.Settings(data_dir=tmp_path, policy_dir=tmp_path / "x", secrets="memory")
    assert explicit.policy_dir == tmp_path / "x"  # an explicit setting wins


def test_the_suite_never_uses_the_real_credential_store(tmp_path: Path) -> None:
    """A test that forgets secrets="memory" left a signing key behind at each run."""
    assert Settings(data_dir=tmp_path).secrets == "memory"
