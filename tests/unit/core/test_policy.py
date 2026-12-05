from __future__ import annotations

from pathlib import Path

import pytest

from spia_core.contracts import Source, Verdict
from spia_core.policy import PolicyError, load_policy

POLICIES = Path(__file__).resolve().parents[3] / "policies"


@pytest.mark.parametrize("name", ["permissive", "balanced", "strict"])
def test_shipped_profiles_load(name: str) -> None:
    policy = load_policy(POLICIES / f"{name}.yaml")
    assert policy.profile == name
    assert len(policy.rules) >= 7
    assert policy.verdict_without_findings(Source.WEB) is Verdict.ALLOW


def write(tmp: Path, name: str, text: str) -> Path:
    path = tmp / name
    path.write_text(text, encoding="utf-8")
    return path


BASE = """version: t-1
profile: balanced
thresholds:
  trusted: {warn: 0.5, block: 0.8}
  untrusted: {warn: 0.4, block: 0.7}
detector_weights: {rules: 1.0}
"""


def test_invalid_threshold_reports_the_line(tmp_path: Path) -> None:
    bad = BASE.replace("trusted: {warn: 0.5, block: 0.8}", "trusted: {warn: 0.9, block: 0.8}")
    with pytest.raises(PolicyError) as err:
        load_policy(write(tmp_path, "p.yaml", bad))
    assert err.value.line == 4  # RNF25: the error points to the line


def test_bad_regex_in_rule_file_points_to_rule_file(tmp_path: Path) -> None:
    write(
        tmp_path,
        "rules.yaml",
        "rules:\n  - id: ok\n    category: x\n    weight: 0.5\n    patterns: {en: ['a(']}\n",
    )
    with pytest.raises(PolicyError) as err:
        load_policy(write(tmp_path, "p.yaml", BASE + "rules_file: rules.yaml\n"))
    assert err.value.file is not None and err.value.file.name == "rules.yaml"
    assert "invalid regex" in str(err.value)


def test_upper_case_escapes_are_rejected(tmp_path: Path) -> None:
    write(
        tmp_path,
        "rules.yaml",
        "rules:\n  - id: r\n    category: x\n    weight: 0.5\n    patterns: {en: ['a\\\\Sb']}\n",
    )
    with pytest.raises(PolicyError, match="upper-case escape"):
        load_policy(write(tmp_path, "p.yaml", BASE + "rules_file: rules.yaml\n"))


def test_unknown_keys_are_rejected(tmp_path: Path) -> None:
    with pytest.raises(PolicyError):
        load_policy(write(tmp_path, "p.yaml", BASE + "treshold_typo: 1\n"))


def test_yaml_syntax_error_has_line(tmp_path: Path) -> None:
    with pytest.raises(PolicyError) as err:
        load_policy(write(tmp_path, "p.yaml", "version: [unclosed\nprofile: x\n"))
    assert err.value.line is not None
