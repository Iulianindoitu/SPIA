"""Data contracts shared by all pipeline stages (ARCHITECTURE §6.1)."""

from __future__ import annotations

from enum import StrEnum
from typing import Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field

MAX_INPUT_CHARS = 20_000  # RF40


class Source(StrEnum):
    USER = "user"
    WEB = "web"
    DOCUMENT = "document"
    EMAIL = "email"
    TOOL_RESULT = "tool_result"
    TOOL_DESCRIPTION = "tool_description"
    MODEL_OUTPUT = "model_output"


class Trust(StrEnum):
    TRUSTED = "trusted"
    UNTRUSTED = "untrusted"


def default_trust(source: Source) -> Trust:
    """RF02: only what the user types is trusted; every external source is untrusted."""
    return Trust.TRUSTED if source is Source.USER else Trust.UNTRUSTED


class Verdict(StrEnum):
    ALLOW = "ALLOW"
    WARN = "WARN"
    BLOCK = "BLOCK"
    REVIEW = "REVIEW"
    ERROR = "ERROR"


Stage = Literal["V", "S0", "S1", "S2", "S3", "S4", "S5", "TG"]


class Frozen(BaseModel):
    model_config = ConfigDict(frozen=True)


class AnalysisInput(Frozen):
    text: str
    source: Source = Source.USER
    trust: Trust | None = None  # None = derived from the source (RF02)
    run_id: UUID = Field(default_factory=uuid4)
    agent_id: str = "chat"

    @property
    def effective_trust(self) -> Trust:
        return self.trust or default_trust(self.source)


class Span(Frozen):
    """Character offsets in the ORIGINAL input text (end exclusive)."""

    start: int
    end: int


class Finding(Frozen):
    """What a detector observed. Detectors never decide (SRS §3.5)."""

    detector: str
    stage: Stage
    score: float = Field(ge=0.0, le=1.0)
    category: str
    rule_id: str | None = None
    span: Span | None = None
    fragment: str | None = None
    view: str = "text"  # "text" or the name of a decoded view, e.g. "base64"
    message_key: str


class StageTrace(Frozen):
    """Timing of one stage, used by the audit log and the flow animation (RF21, RF26)."""

    stage: Stage
    duration_us: int
    findings: int
    score: float = 0.0


class Decision(Frozen):
    run_id: UUID
    verdict: Verdict
    score: float = Field(ge=0.0, le=1.0)
    findings: tuple[Finding, ...] = ()
    explanation: tuple[str, ...] = ()  # i18n keys, most important first
    decided_by: str | None = None  # rule id or "threshold" or "default"
    policy_version: str
    latency_ms: float
    stages: tuple[StageTrace, ...] = ()
    trust: Trust
    source: Source
