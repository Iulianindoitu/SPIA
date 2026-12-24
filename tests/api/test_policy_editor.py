"""Policy editor (RF29): validated before saving, backed up, applied without a restart."""

from __future__ import annotations

import _winapi
import shutil
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spia_app.config import Settings
from spia_app.main import create_app
from tests.conftest import TOKEN, make_ollama, ollama_handler

UI = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def api(settings: Settings, tmp_path: Path) -> Iterator[TestClient]:
    policies = tmp_path / "policies"
    shutil.copytree(settings.policy_dir, policies, ignore=shutil.ignore_patterns(".history"))
    cfg = settings.model_copy(update={"policy_dir": policies})
    app = create_app(cfg, TOKEN, ollama=make_ollama(ollama_handler))
    with TestClient(app, base_url="http://127.0.0.1") as client:
        yield client


def file(api: TestClient, name: str) -> dict[str, str]:
    files = {f["name"]: f for f in api.get("/api/v1/policies/files", headers=UI).json()}
    return files[name]


def test_lists_only_the_editable_files(api: TestClient) -> None:
    names = [f["name"] for f in api.get("/api/v1/policies/files", headers=UI).json()]
    assert names == [
        "balanced.yaml",
        "permissive.yaml",
        "strict.yaml",
        "rules/core.yaml",
        "tools.yaml",
    ]
    for bad in ("../secrets.yaml", "rules/../balanced.yaml", "C:/x.yaml"):
        resp = api.post(
            "/api/v1/policies/files/validate",
            params={"name": bad},
            json={"content": "x"},
            headers=UI,
        )
        assert resp.status_code == 404


def test_invalid_edit_is_refused_with_file_and_line(api: TestClient) -> None:
    f = file(api, "tools.yaml")
    broken = f["content"].replace("risk: external", "risk: launch", 1)
    check = api.post(
        "/api/v1/policies/files/validate",
        params={"name": "tools.yaml"},
        json={"content": broken},
        headers=UI,
    ).json()
    assert not check["ok"] and check["issues"][0]["file"] == "tools.yaml"
    assert check["issues"][0]["line"] and "risk" in check["issues"][0]["message"]
    saved = api.put(
        "/api/v1/policies/files",
        params={"name": "tools.yaml"},
        json={"content": broken, "base_sha256": f["sha256"]},
        headers=UI,
    ).json()
    assert not saved["ok"]
    assert file(api, "tools.yaml")["content"] == f["content"]  # nothing written


def test_invalid_edit_is_located_when_the_temp_folder_has_another_spelling(
    api: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Windows may give %TEMP% in its short form (RUNNER~1). A junction also makes the path
    # differ from the resolved one, and works where short names are off.
    (tmp_path / "temp").mkdir()
    _winapi.CreateJunction(str(tmp_path / "temp"), str(tmp_path / "link"))
    monkeypatch.setattr("tempfile.tempdir", str(tmp_path / "link"))
    broken = file(api, "tools.yaml")["content"].replace("risk: external", "risk: launch", 1)
    check = api.post(
        "/api/v1/policies/files/validate",
        params={"name": "tools.yaml"},
        json={"content": broken},
        headers=UI,
    ).json()
    assert not check["ok"] and check["issues"][0]["file"] == "tools.yaml"


def test_valid_edit_applies_at_once(api: TestClient, settings: Settings, tmp_path: Path) -> None:
    f = file(api, "balanced.yaml")
    edited = f["content"].replace("version: balanced-4", "version: balanced-4a")
    saved = api.put(
        "/api/v1/policies/files",
        params={"name": "balanced.yaml"},
        json={"content": edited, "base_sha256": f["sha256"]},
        headers=UI,
    ).json()
    assert saved["ok"] and saved["profiles"]["balanced"] == "balanced-4a"
    assert api.get("/api/v1/policies", headers=UI).json()["version"] == "balanced-4a"
    backups = list((tmp_path / "policies" / ".history").glob("balanced.yaml.*.yaml"))
    assert len(backups) == 1 and "version: balanced-4\n" in backups[0].read_text(encoding="utf-8")
    # Someone saved meanwhile: the old base is refused instead of overwriting their change.
    stale = api.put(
        "/api/v1/policies/files",
        params={"name": "balanced.yaml"},
        json={"content": f["content"], "base_sha256": f["sha256"]},
        headers=UI,
    )
    assert stale.status_code == 409
    events = api.get("/api/v1/audit/events", params={"stage": "admin"}, headers=UI).json()
    assert any(e["type"] == "policy_edited" for e in events)


def test_a_rule_edit_is_checked_against_every_profile(api: TestClient) -> None:
    f = file(api, "rules/core.yaml")
    broken = f["content"].replace("weight: 0.9", "weight: 9", 1)
    check = api.post(
        "/api/v1/policies/files/validate",
        params={"name": "rules/core.yaml"},
        json={"content": broken},
        headers=UI,
    ).json()
    assert not check["ok"] and check["issues"][0]["file"] == "rules/core.yaml"
    assert len(check["issues"]) == 1  # the same error is reported once, not per profile


def test_the_list_shows_a_file_changed_outside_spia(api: TestClient, tmp_path: Path) -> None:
    """The profiles are kept in memory (stage 15): any change of a file must be seen."""

    def strict() -> Any:
        listed = api.get("/api/v1/policies", headers=UI).json()["profiles"]
        return next(p for p in listed if p["name"] == "strict")

    assert strict()["ok"] and strict()["error"] is None
    path = tmp_path / "policies" / "strict.yaml"
    good = path.read_text(encoding="utf-8")
    path.write_text(good + "\nunknown_field: 1\n", encoding="utf-8")
    assert not strict()["ok"] and strict()["error"]
    path.write_text(good, encoding="utf-8")
    assert strict()["ok"] and strict()["error"] is None
