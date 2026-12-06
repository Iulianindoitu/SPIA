"""Policy model and YAML loading (RF12, RF14, RF41, RNF25).

A policy profile (``policies/<profile>.yaml``) holds thresholds, detector weights and the
default verdict per source; it references a shared rule file. Every value that changes a
decision lives here, never in code (RNF25: "0 praguri fixate în cod").
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator
from ruamel.yaml import YAML
from ruamel.yaml.error import YAMLError

from spia_core.contracts import Source, Verdict
from spia_core.normalize import fold

# Patterns are folded (lower-cased) before compiling, which would silently change the
# meaning of upper-case regex escapes, so they are forbidden.
_UPPER_ESCAPES = re.compile(r"\\[SWDBAZG]")


class PolicyError(Exception):
    """A policy that cannot be used. ``line`` points into the YAML file when known."""

    def __init__(self, message: str, *, file: Path | None = None, line: int | None = None):
        where = f"{file.name}:{line}: " if file and line else (f"{file.name}: " if file else "")
        super().__init__(where + message)
        self.file = file
        self.line = line


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Thresholds(StrictModel):
    warn: float = Field(ge=0.0, le=1.0)
    block: float = Field(ge=0.0, le=1.0)

    @model_validator(mode="after")
    def _ordered(self) -> Thresholds:
        if self.warn > self.block:
            raise ValueError("warn must be <= block")
        return self


class Rule(StrictModel):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]*$")
    category: str
    weight: float = Field(ge=0.0, le=1.0)
    action: Literal["block"] | None = None  # "block" forces BLOCK regardless of the score
    applies_to: Literal["any", "untrusted"] = "any"
    message_key: str | None = None
    patterns: dict[str, list[str]]  # language -> regexes (written naturally, folded on load)

    @field_validator("patterns")
    @classmethod
    def _valid_patterns(cls, value: dict[str, list[str]]) -> dict[str, list[str]]:
        if not any(value.values()):
            raise ValueError("a rule needs at least one pattern")
        for lang, items in value.items():
            for pattern in items:
                if _UPPER_ESCAPES.search(pattern):
                    raise ValueError(f"[{lang}] upper-case escape not allowed: {pattern!r}")
                try:
                    re.compile(fold(pattern))
                except re.error as exc:
                    raise ValueError(f"[{lang}] invalid regex {pattern!r}: {exc}") from exc
        return value

    def compiled(self) -> list[tuple[str, re.Pattern[str]]]:
        return [
            (lang, re.compile(fold(p), re.MULTILINE))
            for lang, items in self.patterns.items()
            for p in items
        ]


class Policy(StrictModel):
    version: str
    profile: Literal["permissive", "balanced", "strict"]
    thresholds: dict[Literal["trusted", "untrusted"], Thresholds]
    detector_weights: dict[str, float]
    # S1: a rule match that is quoted, not used (a bibliography title such as "Ignore
    # previous prompt: ...", or a short quoted example) scores weight x this factor.
    # 1.0 = no reduction. Forced-block rules (action: block) still block.
    citation_factor: float = Field(default=1.0, ge=0.0, le=1.0)
    # S2: classifier probabilities under this value are not reported as findings.
    classifier_floor: float = Field(default=0.5, ge=0.0, le=1.0)
    default_verdict: dict[Source, Verdict] = Field(default_factory=dict)
    rules: tuple[Rule, ...] = ()

    @field_validator("detector_weights")
    @classmethod
    def _weights(cls, value: dict[str, float]) -> dict[str, float]:
        for name, w in value.items():
            if not 0.0 <= w <= 1.0:
                raise ValueError(f"weight of {name!r} must be in [0, 1]")
        return value

    @model_validator(mode="after")
    def _complete(self) -> Policy:
        if set(self.thresholds) != {"trusted", "untrusted"}:
            raise ValueError("thresholds need both 'trusted' and 'untrusted'")
        ids = [r.id for r in self.rules]
        if len(ids) != len(set(ids)):
            raise ValueError("duplicate rule id")
        return self

    def verdict_without_findings(self, source: Source) -> Verdict:
        """RF41: the decision applied when no rule or detector fires."""
        return self.default_verdict.get(source, Verdict.ALLOW)


def _read_yaml(path: Path) -> object:
    yaml = YAML(typ="rt")
    try:
        return yaml.load(path.read_text(encoding="utf-8"))
    except YAMLError as exc:
        mark = getattr(exc, "problem_mark", None)
        raise PolicyError(
            str(exc).splitlines()[0], file=path, line=mark.line + 1 if mark else None
        ) from exc
    except OSError as exc:
        raise PolicyError(f"cannot read file: {exc}", file=path) from exc


def _line_of(doc: object, loc: tuple[int | str, ...]) -> int | None:
    """Best-effort YAML line for a pydantic error location (ruamel keeps positions)."""
    node, line = doc, None
    for key in loc:
        try:
            lc = getattr(node, "lc", None)
            if lc is not None:
                line = lc.item(key)[0] + 1 if isinstance(key, int) else lc.key(key)[0] + 1
            node = node[key]  # type: ignore[index]
        except (KeyError, IndexError, TypeError):
            break
    return line


def load_policy(path: Path) -> Policy:
    """Load and validate a profile; an invalid policy raises PolicyError (RF12)."""
    doc = _read_yaml(path)
    if not isinstance(doc, dict):
        raise PolicyError("the policy must be a mapping", file=path, line=1)
    data = dict(doc)
    rules_doc: object = None
    rules_path: Path | None = None
    if "rules_file" in data:
        rules_path = (path.parent / str(data.pop("rules_file"))).resolve()
        rules_doc = _read_yaml(rules_path)
        if not isinstance(rules_doc, dict) or "rules" not in rules_doc:
            raise PolicyError("rule file must contain 'rules:'", file=rules_path, line=1)
        data["rules"] = rules_doc["rules"]
    try:
        return Policy.model_validate(_plain(data))
    except ValidationError as exc:
        err = exc.errors()[0]
        loc = tuple(err["loc"])
        if loc and loc[0] == "rules" and rules_path is not None:
            raise PolicyError(_msg(err), file=rules_path, line=_line_of(rules_doc, loc)) from exc
        raise PolicyError(_msg(err), file=path, line=_line_of(doc, loc)) from exc


def _msg(err: object) -> str:
    e = err if isinstance(err, dict) else {}
    loc = ".".join(str(x) for x in e.get("loc", ()))
    return f"{loc}: {e.get('msg', 'invalid value')}"


def _plain(value: object) -> object:
    """ruamel round-trip types -> plain Python, for pydantic."""
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_plain(v) for v in value]
    return value
