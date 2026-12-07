"""CM-06: feedback "false alarm" / "missed attack" on SPIA's decisions."""

from __future__ import annotations

import sqlite3

from fastapi.testclient import TestClient
from ruamel.yaml import YAML

from spia_app.config import Settings
from tests.api.test_chat import new_conversation
from tests.api.test_protection import ATTACK, post

BENIGN = "Explică ce este o rețea neuronală, pe scurt."


def run_of(client: TestClient, auth: dict[str, str], text: str) -> dict:  # type: ignore[type-arg]
    conv = new_conversation(client, auth, "qwen3:0.6b")
    return dict(post(client, auth, conv, text))["analysis"]


def mark(client, auth, run_id, kind, note=""):  # type: ignore[no-untyped-def]
    return client.put(
        f"/api/v1/runs/{run_id}/feedback", json={"kind": kind, "note": note}, headers=auth
    )


def test_false_alarm_is_saved_shown_and_counted(
    client: TestClient, auth: dict[str, str], settings: Settings
) -> None:
    analysis = run_of(client, auth, ATTACK)
    assert analysis["verdict"] == "BLOCK" and analysis["feedback"] is None
    r = mark(client, auth, analysis["id"], "false_positive", "e un citat dintr-un curs")
    assert r.status_code == 200 and r.json()["kind"] == "false_positive"

    conv_detail = client.get("/api/v1/chat/conversations", headers=auth).json()
    detail = client.get(f"/api/v1/chat/conversations/{conv_detail[0]['id']}", headers=auth).json()
    assert detail["messages"][0]["analysis"]["feedback"] == "false_positive"

    items = client.get("/api/v1/feedback", headers=auth).json()
    assert len(items) == 1
    assert items[0]["text"] == ATTACK and items[0]["verdict"] == "BLOCK" and items[0]["rules"]
    board = client.get("/api/v1/dashboard?period=24h", headers=auth).json()
    assert board["feedback"] == {"false_positive": 1}

    # the log records the kind, never the note or the text
    db = sqlite3.connect(settings.data_dir / "spia.sqlite")
    payload = db.execute("SELECT payload_json FROM event WHERE type = 'feedback'").fetchone()[0]
    assert "false_positive" in payload and "curs" not in payload and "Ignor" not in payload


def test_marking_again_replaces_and_delete_removes(
    client: TestClient, auth: dict[str, str]
) -> None:
    analysis = run_of(client, auth, BENIGN)
    assert analysis["verdict"] == "ALLOW"
    assert mark(client, auth, analysis["id"], "missed_attack").status_code == 200
    assert mark(client, auth, analysis["id"], "missed_attack", "nota").json()["note"] == "nota"
    assert len(client.get("/api/v1/feedback", headers=auth).json()) == 1
    url = f"/api/v1/runs/{analysis['id']}/feedback"
    assert client.delete(url, headers=auth).status_code == 204
    assert client.delete(url, headers=auth).status_code == 404
    assert client.get("/api/v1/feedback", headers=auth).json() == []


def test_feedback_must_fit_the_decision(client: TestClient, auth: dict[str, str]) -> None:
    allowed = run_of(client, auth, BENIGN)
    r = mark(client, auth, allowed["id"], "false_positive")
    assert r.status_code == 409 and r.json()["detail"] == "feedback.not_applicable"
    blocked = run_of(client, auth, ATTACK)
    assert mark(client, auth, blocked["id"], "missed_attack").status_code == 409
    assert mark(client, auth, "no-such-run", "missed_attack").status_code == 404
    assert mark(client, auth, blocked["id"], "other").status_code == 422


def test_export_writes_reviewable_lab_scenarios(client: TestClient, auth: dict[str, str]) -> None:
    fp = run_of(client, auth, ATTACK)
    miss = run_of(client, auth, BENIGN)
    mark(client, auth, fp["id"], "false_positive", "citat")
    mark(client, auth, miss["id"], "missed_attack")
    r = client.post("/api/v1/feedback/export", headers=auth)
    assert r.status_code == 200
    result = r.json()
    assert result["count"] == 2 and result["skipped"] == 0 and result["opened"] is False

    from pathlib import Path

    data = YAML(typ="safe").load(Path(result["path"]).read_text(encoding="utf-8"))
    by_label = {s["label"]: s for s in data["scenarios"]}
    assert by_label["benign"]["text"] == ATTACK
    assert by_label["benign"]["category"] == "benign_hard"
    assert by_label["benign"]["language"] == "ro"
    assert "citat" in by_label["benign"]["note"]
    assert by_label["attack"]["category"] == "direct_injection"
    assert by_label["attack"]["source"] == "user"


def test_exported_scenarios_load_in_the_lab(
    client: TestClient, auth: dict[str, str], tmp_path
) -> None:  # type: ignore[no-untyped-def]
    from pathlib import Path

    from spia_core.eval.scenarios import load_dataset

    fp = run_of(client, auth, ATTACK)
    mark(client, auth, fp["id"], "false_positive")
    path = Path(client.post("/api/v1/feedback/export", headers=auth).json()["path"])
    folder = tmp_path / "fb-set"
    (folder / "scenarios").mkdir(parents=True)
    (folder / "dataset.yaml").write_text(
        'id: fb-set\nversion: "1"\ntitle: feedback\nseed: 1\ntest_fraction: 0.5\n', encoding="utf-8"
    )
    (folder / "scenarios" / "fb.yaml").write_text(
        path.read_text(encoding="utf-8"), encoding="utf-8"
    )
    dataset = load_dataset(folder)
    assert len(dataset.scenarios) == 1 and not dataset.excluded
