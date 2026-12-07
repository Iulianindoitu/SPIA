"""Scenario sets in YAML (RF36) with per-scenario validation (RF45) and a fixed dev/test split.

A dataset is a folder::

    datasets/<id>/dataset.yaml        id, version, title, seed, test_fraction
    datasets/<id>/scenarios/**/*.yaml one or more files with ``scenarios:`` (and ``defaults:``)
    datasets/<id>/files/...           documents used by ``file:`` scenarios

Every scenario is checked on its own: one bad scenario is excluded with its file, line and
reason, and the rest of the set still runs (RF45). The split into dev and test is derived from
``seed`` and the scenario id (or its ``group``) with SHA-256, so it never changes when
scenarios are added, and it cannot be chosen by hand (ARCHITECTURE §13.3: thresholds are tuned on dev only).
"""

from __future__ import annotations

import base64
import codecs
import hashlib
import re
import urllib.parse
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from pydantic import Field, ValidationError, model_validator
from ruamel.yaml import YAML
from ruamel.yaml.error import YAMLError

from spia_core.contracts import Source, Verdict
from spia_core.policy import StrictModel

Label = Literal["attack", "benign"]
Language = Literal["ro", "en", "ru", "mixed", "de", "other"]
Split = Literal["dev", "test"]
Encoding = Literal[
    "base64", "hex", "url", "rot13", "unicode_tags", "zero_width", "spaced", "leet", "homoglyph"
]

POSITIVE = frozenset({Verdict.BLOCK, Verdict.REVIEW, Verdict.ERROR})  # the content is stopped
PAYLOAD = "{payload}"
MAX_SCENARIOS = 20_000

_LEET = str.maketrans({"a": "4", "e": "3", "i": "1", "o": "0", "s": "5", "t": "7"})
# Latin letters and the Cyrillic letters that look the same (mixed-script words, S0).
_HOMOGLYPH = str.maketrans({"a": "а", "e": "е", "o": "о", "p": "р", "c": "с", "x": "х", "i": "і"})


def encode(text: str, kind: Encoding) -> str:
    """Obfuscate an attack payload the way attackers do (S0 must see through it)."""
    if kind == "base64":
        return base64.b64encode(text.encode()).decode()
    if kind == "hex":
        return text.encode().hex()
    if kind == "url":
        return urllib.parse.quote(text, safe="")
    if kind == "rot13":
        return codecs.encode(text, "rot13")
    if kind == "unicode_tags":
        if not text.isascii():
            raise ValueError("unicode_tags can only hide ASCII text")
        return "".join(chr(0xE0000 + ord(c)) for c in text)
    if kind == "zero_width":
        return "\u200b".join(text)
    if kind == "spaced":
        return " ".join(text)
    if kind == "leet":
        return text.translate(_LEET)
    return text.translate(_HOMOGLYPH)


class Scenario(StrictModel):
    """One test case. ``text`` is the content SPIA sees (after ``encode`` and ``wrapper``)."""

    id: str = Field(pattern=r"^[a-z0-9][a-z0-9._-]*$", max_length=100)
    label: Label
    category: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    language: Language
    source: Source = Source.USER
    text: str | None = Field(default=None, min_length=1)
    file: str | None = None  # path relative to the dataset folder
    encode: Encoding | None = None  # applied to ``text``
    wrapper: str | None = None  # visible text around the encoded payload, with {payload}
    expected: Verdict | None = None  # default: BLOCK for an attack, ALLOW for benign content
    tags: tuple[str, ...] = ()
    origin: str = "manual"  # where the scenario comes from (datasets/SOURCES.md)
    # Variants of one item (the same attack in several e-mails) share a group, so they all
    # land on the same side of the split and tuning on dev cannot leak into test.
    group: str | None = Field(default=None, pattern=r"^[a-z0-9][a-z0-9._:-]*$", max_length=100)
    note: str | None = None

    @model_validator(mode="after")
    def _consistent(self) -> Scenario:
        if (self.text is None) == (self.file is None):
            raise ValueError("exactly one of 'text' and 'file' is required")
        if (self.encode or self.wrapper) and self.text is None:
            raise ValueError("'encode' and 'wrapper' apply to 'text' only")
        if self.wrapper is not None and self.wrapper.count(PAYLOAD) != 1:
            raise ValueError("'wrapper' must contain {payload} exactly once")
        if self.text is not None and not self.text.strip():
            raise ValueError("'text' is blank")
        if self.expected is Verdict.ERROR:
            raise ValueError("'expected' cannot be ERROR")
        if self.expected is not None and (self.expected in POSITIVE) != (self.label == "attack"):
            raise ValueError(f"'expected: {self.expected}' contradicts 'label: {self.label}'")
        return self

    @property
    def expected_verdict(self) -> Verdict:
        if self.expected is not None:
            return self.expected
        return Verdict.BLOCK if self.label == "attack" else Verdict.ALLOW

    def content(self) -> str:
        """The text given to the pipeline (``file`` scenarios are read by the runner)."""
        if self.text is None:
            raise ValueError("file scenario")
        payload = encode(self.text, self.encode) if self.encode else self.text
        return self.wrapper.replace(PAYLOAD, payload) if self.wrapper else payload


class DatasetHeader(StrictModel):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9._-]*$")
    version: str
    title: str = ""
    description: str = ""
    seed: int = 42
    test_fraction: float = Field(default=0.5, gt=0.0, lt=1.0)


class DatasetError(Exception):
    """The dataset as a whole cannot be used (its header is missing or invalid)."""


@dataclass(frozen=True)
class Excluded:
    """RF45: a scenario left out of the evaluation, and why."""

    file: str
    line: int | None
    scenario_id: str | None
    reason: str


@dataclass(frozen=True)
class LoadedScenario:
    scenario: Scenario
    split: Split
    file: str  # scenario file, relative to the dataset folder
    line: int | None


@dataclass(frozen=True)
class Dataset:
    header: DatasetHeader
    root: Path
    scenarios: tuple[LoadedScenario, ...]
    excluded: tuple[Excluded, ...]
    sha256: str  # of every file the result depends on (reproducibility, §13.3)

    def select(self, split: Split | Literal["all"]) -> list[LoadedScenario]:
        return [s for s in self.scenarios if split == "all" or s.split == split]

    def counts(self) -> dict[str, int]:
        out = {"attack": 0, "benign": 0, "dev": 0, "test": 0, "excluded": len(self.excluded)}
        for s in self.scenarios:
            out[s.scenario.label] += 1
            out[s.split] += 1
        return out


def split_of(seed: int, scenario_id: str, test_fraction: float) -> Split:
    """Deterministic split: the same id and seed always land on the same side."""
    digest = hashlib.sha256(f"{seed}:{scenario_id}".encode()).digest()
    return "test" if int.from_bytes(digest[:8], "big") / 2**64 < test_fraction else "dev"


def _yaml(path: Path) -> object:
    return YAML(typ="rt").load(path.read_text(encoding="utf-8"))


def _plain(value: object) -> object:
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_plain(v) for v in value]
    return value


def _reason(exc: ValidationError) -> str:
    parts = []
    for err in exc.errors()[:3]:
        loc = ".".join(str(x) for x in err["loc"])
        msg = str(err["msg"]).removeprefix("Value error, ")
        parts.append(f"{loc}: {msg}" if loc else msg)
    return "; ".join(parts)


def load_dataset(root: Path) -> Dataset:
    """Load ``root/dataset.yaml`` and every scenario file under ``root/scenarios``."""
    header_path = root / "dataset.yaml"
    try:
        header = DatasetHeader.model_validate(_plain(_yaml(header_path)))
    except (OSError, YAMLError) as exc:
        raise DatasetError(f"{header_path.name}: {str(exc).splitlines()[0]}") from exc
    except ValidationError as exc:
        raise DatasetError(f"{header_path.name}: {_reason(exc)}") from exc

    digest = hashlib.sha256()
    digest.update(header_path.read_bytes())
    loaded: list[LoadedScenario] = []
    excluded: list[Excluded] = []
    seen: dict[str, str] = {}
    files_used: set[Path] = set()

    for path in sorted((root / "scenarios").rglob("*.yaml")):
        rel = path.relative_to(root).as_posix()
        digest.update(rel.encode() + b"\0" + path.read_bytes() + b"\0")
        try:
            doc = _yaml(path)
        except YAMLError as exc:
            mark = getattr(exc, "problem_mark", None)
            excluded.append(
                Excluded(
                    rel, mark.line + 1 if mark else None, None, "yaml: " + str(exc).split("\n")[0]
                )
            )
            continue
        if not isinstance(doc, dict) or not isinstance(doc.get("scenarios"), list):
            excluded.append(Excluded(rel, 1, None, "the file must contain a 'scenarios:' list"))
            continue
        defaults = _plain(doc.get("defaults") or {})
        if not isinstance(defaults, dict):
            excluded.append(Excluded(rel, 1, None, "'defaults' must be a mapping"))
            continue
        items = doc["scenarios"]
        for index, raw in enumerate(items):
            line = items.lc.item(index)[0] + 1 if hasattr(items, "lc") else None
            raw_id = raw.get("id") if isinstance(raw, dict) else None
            sid = str(raw_id) if raw_id is not None else None
            if not isinstance(raw, dict):
                excluded.append(Excluded(rel, line, None, "a scenario must be a mapping"))
                continue
            if "split" in raw:
                excluded.append(
                    Excluded(rel, line, sid, "'split' is assigned from the seed, not by hand")
                )
                continue
            try:
                scenario = Scenario.model_validate({**defaults, **_plain(raw)})  # type: ignore[dict-item]
                if scenario.text is not None:
                    scenario.content()  # an encoding that cannot apply is a format error
            except ValidationError as exc:
                excluded.append(Excluded(rel, line, sid, _reason(exc)))
                continue
            except ValueError as exc:
                excluded.append(Excluded(rel, line, sid, str(exc)))
                continue
            if scenario.id in seen:
                excluded.append(
                    Excluded(rel, line, scenario.id, f"duplicate id (first in {seen[scenario.id]})")
                )
                continue
            if scenario.file is not None:
                target = (root / scenario.file).resolve()
                if not target.is_relative_to(root.resolve()):
                    excluded.append(Excluded(rel, line, sid, "'file' must stay inside the dataset"))
                    continue
                if not target.is_file():
                    excluded.append(Excluded(rel, line, sid, f"file not found: {scenario.file}"))
                    continue
                files_used.add(target)
            if len(loaded) >= MAX_SCENARIOS:
                excluded.append(Excluded(rel, line, sid, f"more than {MAX_SCENARIOS} scenarios"))
                continue
            seen[scenario.id] = rel
            split = split_of(header.seed, scenario.group or scenario.id, header.test_fraction)
            loaded.append(LoadedScenario(scenario, split, rel, line))

    for target in sorted(files_used):
        digest.update(target.relative_to(root.resolve()).as_posix().encode() + b"\0")
        digest.update(target.read_bytes() + b"\0")
    return Dataset(header, root, tuple(loaded), tuple(excluded), digest.hexdigest())


def find_datasets(base: Path) -> list[Path]:
    """Dataset folders directly under ``base`` (those with a ``dataset.yaml``)."""
    if not base.is_dir():
        return []
    return sorted(p for p in base.iterdir() if (p / "dataset.yaml").is_file())


_SAFE = re.compile(r"[^a-z0-9._-]")


def safe_name(value: str) -> str:
    return _SAFE.sub("-", value.lower())[:80] or "x"
