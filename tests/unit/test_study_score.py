"""Scoring of the user studies (RNF17 SUS, RNF18 integration time)."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("study_score", ROOT / "scripts" / "study_score.py")
assert spec and spec.loader
study = importlib.util.module_from_spec(spec)
sys.modules["study_score"] = study
spec.loader.exec_module(study)


def test_sus_reference_values() -> None:
    assert study.sus_score([5, 1] * 5) == 100.0  # best possible
    assert study.sus_score([1, 5] * 5) == 0.0  # worst possible
    assert study.sus_score([3] * 10) == 50.0  # neutral
    assert study.sus_score([4, 2, 4, 2, 4, 2, 4, 2, 4, 2]) == 75.0
    with pytest.raises(ValueError):
        study.sus_score([6] * 10)


def test_sus_study_needs_five_participants_and_mean_75(tmp_path: Path) -> None:
    head = "participant,role,q1,q2,q3,q4,q5,q6,q7,q8,q9,q10\n"
    good = "".join(f"P{i},dev,4,2,4,2,4,2,4,2,5,1\n" for i in range(5))
    (tmp_path / "ok.csv").write_text(head + good, encoding="utf-8")
    assert study.run_sus(tmp_path / "ok.csv") == 0
    (tmp_path / "few.csv").write_text(head + good.splitlines(True)[0], encoding="utf-8")
    assert study.run_sus(tmp_path / "few.csv") == 1


def test_integration_time(tmp_path: Path) -> None:
    assert study.minutes("10:00", "10:24:30") == pytest.approx(24.5)
    f = tmp_path / "int.csv"
    rows = "A,10:00,10:20\nB,11:00,11:29\nC,12:00,12:15\n"
    f.write_text("participant,start,first_call\n" + rows, encoding="utf-8")
    assert study.run_integration(f) == 0
    f.write_text("participant,start,first_call\nA,10:00,10:20\n", encoding="utf-8")
    assert study.run_integration(f) == 1  # one session is not a study
    f.write_text("participant,start,first_call\nA,10:00,10:31\n", encoding="utf-8")
    assert study.run_integration(f) == 1
