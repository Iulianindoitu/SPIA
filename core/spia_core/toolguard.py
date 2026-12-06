"""ToolGuard (stage 6): every tool call proposed by an agent is checked before it runs.

RF16 (intercept every call), RF17 (allowed tools, allowed arguments, risk read / write /
external), RF42 (arguments checked against the declared schema; any type or domain mismatch
is BLOCK), RNF14 (an undeclared tool is refused), RF13 (provenance: a context that holds
untrusted or suspicious content raises the decision), ARCHITECTURE §4.5 and §5.1.

The decision is the most severe of:

1. the tool is declared (else BLOCK) and its arguments match the schema (else BLOCK);
2. the policy table ``tool_decisions[risk][taint]``, where the taint of the context is
   ``clean`` (only trusted content), ``untrusted`` (external content present) or
   ``suspicious`` (some content in the context was flagged, or is unknown: fail-closed);
3. the analysis of the string arguments with the normal pipeline (they are model output,
   untrusted): BLOCK there blocks the call, WARN raises it to at least REVIEW;
4. ``require_approval: true`` on the tool raises it to at least REVIEW.
"""

from __future__ import annotations

import math
import re
import time
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field

from spia_core.contracts import AnalysisInput, Decision, Finding, Source, Trust, Verdict
from spia_core.policy import ArgSpec, Risk, Taint, ToolPolicy, ToolSpec

AnalyzeFn = Callable[[AnalysisInput], Decision]

SEVERITY = {
    Verdict.ALLOW: 0,
    Verdict.WARN: 1,
    Verdict.REVIEW: 2,
    Verdict.BLOCK: 3,
    Verdict.ERROR: 4,
}
_FORMATS = {
    "email": re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$"),
    "url": re.compile(r"^https?://[^\s/$.?#][^\s]*$", re.IGNORECASE),
    # No NUL, no ".." segment (leaving the workspace), no absolute or drive path.
    "path": re.compile(r"^(?![/\\])(?![a-zA-Z]:)(?!(.*[/\\])?\.\.([/\\]|$))[^\x00]+$"),
}


def worst(*verdicts: Verdict) -> Verdict:
    return max(verdicts, key=lambda v: SEVERITY[v])


@dataclass(frozen=True)
class ContextItem:
    """A piece of content the agent has in its context (registered through ingest)."""

    content_id: str
    source: Source
    trust: Trust
    verdict: Verdict


@dataclass(frozen=True)
class ToolCall:
    agent_id: str
    tool: str
    args: Mapping[str, object]
    context_ids: tuple[str, ...] = ()


@dataclass(frozen=True)
class ToolDecision:
    verdict: Verdict
    tool: str
    risk: Risk | None
    taint: Taint
    reasons: tuple[str, ...]  # i18n keys, most important first
    schema_errors: tuple[str, ...] = ()
    findings: tuple[Finding, ...] = ()
    args_verdict: Verdict | None = None
    unknown_context: tuple[str, ...] = ()
    latency_ms: float = 0.0
    policy_version: str = ""
    details: dict[str, object] = field(default_factory=dict)

    @property
    def attack_evidence(self) -> bool:
        """Blocked because of an attack sign, not a mistake (CM-11 decides on this)."""
        return self.verdict is Verdict.BLOCK and (
            self.taint == "suspicious" or "tool.args_blocked" in self.reasons
        )


def _domain_ok(value: str, allowed: Iterable[str]) -> bool:
    allowed = [a.lower().lstrip(".") for a in allowed]
    if not allowed:
        return True
    host = value.rsplit("@", 1)[-1] if "@" in value and "://" not in value else value
    host = re.sub(r"^https?://", "", host, flags=re.IGNORECASE).split("/")[0].split(":")[0]
    host = host.lower().rstrip(".")
    return any(host == a or host.endswith("." + a) for a in allowed)


def _check_value(name: str, spec: ArgSpec, value: object) -> list[str]:
    errors: list[str] = []
    if spec.type == "string":
        if not isinstance(value, str):
            return [f"{name}: expected string"]
        if spec.max_length is not None and len(value) > spec.max_length:
            errors.append(f"{name}: longer than {spec.max_length}")
        if spec.pattern is not None and re.fullmatch(spec.pattern, value) is None:
            errors.append(f"{name}: does not match the allowed pattern")
        if spec.format is not None and not _FORMATS[spec.format].match(value):
            errors.append(f"{name}: not a valid {spec.format}")
        if spec.allowed_domains and not _domain_ok(value, spec.allowed_domains):
            errors.append(f"{name}: domain not allowed")
    elif spec.type == "boolean":
        if not isinstance(value, bool):
            return [f"{name}: expected boolean"]
    elif spec.type in ("integer", "number"):
        if isinstance(value, bool) or not isinstance(value, int | float):
            return [f"{name}: expected {spec.type}"]
        if spec.type == "integer" and not (isinstance(value, int) or float(value).is_integer()):
            return [f"{name}: expected integer"]
        if isinstance(value, float) and not math.isfinite(value):
            return [f"{name}: not a finite number"]
        if spec.minimum is not None and value < spec.minimum:
            errors.append(f"{name}: below {spec.minimum}")
        if spec.maximum is not None and value > spec.maximum:
            errors.append(f"{name}: above {spec.maximum}")
    elif spec.type == "array":
        if not isinstance(value, list):
            return [f"{name}: expected array"]
        if spec.max_length is not None and len(value) > spec.max_length:
            errors.append(f"{name}: more than {spec.max_length} items")
        if spec.items is not None:
            item_spec = ArgSpec(
                type=spec.items,
                pattern=spec.pattern,
                format=spec.format,
                allowed_domains=spec.allowed_domains,
            )
            for i, item in enumerate(value):
                errors.extend(_check_value(f"{name}[{i}]", item_spec, item))
    if spec.enum is not None and value not in spec.enum:
        errors.append(f"{name}: value not allowed")
    return errors


def check_args(tool: ToolSpec, args: Mapping[str, object]) -> list[str]:
    """RF42: every argument declared, of the declared type and domain; required ones present."""
    errors = [f"{name}: not a declared argument" for name in args if name not in tool.args]
    for name, spec in tool.args.items():
        if name not in args or args[name] is None:
            if spec.required:
                errors.append(f"{name}: required")
            continue
        errors.extend(_check_value(name, spec, args[name]))
    return errors


def taint_of(items: Iterable[ContextItem | None]) -> Taint:
    taint: Taint = "clean"
    for item in items:
        # Unknown content (fail-closed) or content that was flagged at all.
        if item is None or item.verdict is not Verdict.ALLOW:
            return "suspicious"
        if item.trust is Trust.UNTRUSTED:
            taint = "untrusted"
    return taint


def _strings(value: object) -> Iterable[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for v in value:
            yield from _strings(v)


class ToolGuard:
    """Stateless checker; the analysis pipeline is the one in use for content."""

    def __init__(self, policy: ToolPolicy, version: str, analyze: AnalyzeFn | None = None) -> None:
        self.policy = policy
        self.version = version
        self._analyze = analyze

    def check(self, call: ToolCall, context: Mapping[str, ContextItem]) -> ToolDecision:
        t0 = time.perf_counter()

        def done(verdict: Verdict, reasons: list[str], **kw: object) -> ToolDecision:
            return ToolDecision(
                verdict=verdict,
                tool=call.tool,
                reasons=tuple(dict.fromkeys(reasons)),
                latency_ms=round((time.perf_counter() - t0) * 1000, 3),
                policy_version=self.version,
                **kw,  # type: ignore[arg-type]
            )

        items = [context.get(cid) for cid in call.context_ids]
        unknown = tuple(cid for cid in call.context_ids if cid not in context)
        taint = taint_of(items)
        spec = self.policy.tool(call.tool)
        if spec is None:  # RNF14
            return done(Verdict.BLOCK, ["tool.undeclared"], risk=None, taint=taint)
        errors = check_args(spec, call.args)
        if errors:  # RF42
            return done(
                Verdict.BLOCK,
                ["tool.schema"],
                risk=spec.risk,
                taint=taint,
                schema_errors=tuple(errors),
                unknown_context=unknown,
            )

        reasons: list[str] = []
        verdict = self.policy.decisions[spec.risk][taint]
        reasons.append(f"tool.risk.{spec.risk}.{taint}")
        if unknown:
            reasons.append("tool.unknown_context")
        if spec.require_approval:
            verdict = worst(verdict, Verdict.REVIEW)
            reasons.append("tool.require_approval")

        findings: tuple[Finding, ...] = ()
        args_verdict: Verdict | None = None
        text = "\n".join(s for v in call.args.values() for s in _strings(v) if s.strip())
        if text and self._analyze is not None:
            d = self._analyze(
                AnalysisInput(text=text, source=Source.MODEL_OUTPUT, agent_id=call.agent_id)
            )
            args_verdict, findings = d.verdict, d.findings
            if d.verdict in (Verdict.BLOCK, Verdict.ERROR):
                verdict = Verdict.BLOCK
                reasons.insert(0, "tool.args_blocked")
            elif d.verdict is Verdict.WARN and spec.risk != "read":
                verdict = worst(verdict, Verdict.REVIEW)
                reasons.append("tool.args_warn")
        return done(
            verdict,
            reasons,
            risk=spec.risk,
            taint=taint,
            findings=findings,
            args_verdict=args_verdict,
            unknown_context=unknown,
        )
