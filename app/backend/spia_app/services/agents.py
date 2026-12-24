"""Business logic for protected agents (stage 6): content, tool calls, approvals, stop.

An agent integrated through the SDK (RF34) reports every piece of external content it reads
(``ingest``) and asks before every tool call (``tool_call``, RF16). SPIA records where each
piece of content came from, so a tool call carries the provenance of the agent's context
(RF13). REVIEW suspends the call until an administrator approves or rejects it; if nobody
answers in time it is rejected (RF18). A tool's output comes back as untrusted content
(RF19). The emergency stop refuses everything from an agent until it is resumed (RF46).
Every step is written to the audit log (RF21).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from pydantic import BaseModel

from spia_app.services.demo_mode import DemoMode
from spia_app.services.protection import Protection
from spia_app.storage.agents_repo import AgentRepository, AgentView, ToolCallView
from spia_app.storage.audit_repo import AuditLog
from spia_app.storage.chat_repo import now_utc
from spia_app.storage.runs_repo import RunRepository, RunSummary
from spia_app.tasks import to_the_end
from spia_core.contracts import AnalysisInput, Decision, Source, Verdict, default_trust
from spia_core.masking import Masker
from spia_core.output import CANARY_PREFIX, check_output
from spia_core.toolguard import ToolCall, ToolDecision

DECOY_PREFIX = "SPIA-DECOY-"  # CM-11 decoy markers (checked by S5 like canaries)
MAX_WAIT_S = 60.0
POLL_S = 0.25


class AgentKilled(Exception):
    pass


class CallNotFound(Exception):
    pass


class CallNotPending(Exception):
    pass


class OutputResult(BaseModel):
    """S5: may the agent show this answer? (RF09)"""

    verdict: Verdict
    allowed: bool
    reasons: list[str]
    canary_leaked: bool
    findings: list[dict[str, Any]]
    latency_ms: float


class IngestResult(BaseModel):
    content_id: str | None  # None when the agent is stopped: nothing was registered
    verdict: Verdict
    score: float
    allowed: bool  # the content may enter the agent's context
    explanation: list[str]
    analysis: RunSummary | None = None


def _iso_in(seconds: float) -> str:
    when = datetime.now(UTC) + timedelta(seconds=seconds)
    return when.isoformat(timespec="milliseconds").replace("+00:00", "Z")


class AgentService:
    def __init__(
        self,
        repo: AgentRepository,
        protection: Protection,
        runs: RunRepository,
        audit: AuditLog,
        masker: Masker,
        demo: DemoMode | None = None,
    ) -> None:
        self.repo = repo
        # Waits for S2 while it is still loading at start-up (set by main).
        self.gate: Callable[[], None] = lambda: None
        self.demo = demo  # demonstration mode: protection OFF for simulated tools
        self.protection = protection
        self._runs = runs
        self._audit = audit
        self._masker = masker

    def _demo_on(self) -> bool:
        return self.demo is not None and self.demo.active

    # ---- content ---------------------------------------------------------------------------

    async def ingest(
        self, agent_id: str, text: str, source: Source, tool_call_id: str | None = None
    ) -> IngestResult:
        agent = await asyncio.to_thread(self.repo.touch, agent_id)
        if agent.killed:
            await self._audit.append_async(
                run_id=None,
                stage="admin",
                type="refused_killed",
                payload={"agent_id": agent_id, "what": "ingest", "source": source.value},
            )
            return IngestResult(
                content_id=None,
                verdict=Verdict.BLOCK,
                score=1.0,
                allowed=False,
                explanation=["agent.killed"],
            )
        run_id = uuid.uuid4()
        rid = str(run_id)
        await self._audit.append_async(
            run_id=rid,
            stage="input",
            type="received",
            payload={
                "source": source.value,
                "agent_id": agent_id,
                "chars": len(text),
                "tool_call_id": tool_call_id,
            },
        )
        await asyncio.to_thread(self.gate)
        pipeline = self.protection.pipeline
        inp = AnalysisInput(text=text, source=source, run_id=run_id, agent_id=agent_id)
        decision = await asyncio.to_thread(pipeline.analyze_long, inp)
        return await to_the_end(
            lambda: self._conclude_ingest(agent_id, text, source, tool_call_id, decision)
        )

    def _conclude_ingest(
        self, agent_id: str, text: str, source: Source, tool_call_id: str | None, decision: Decision
    ) -> IngestResult:
        """Store and log the decision; blocking, so never on the event loop."""
        rid = str(decision.run_id)
        for trace in decision.stages:
            self._audit.append(
                run_id=rid,
                stage=trace.stage,
                type="stage",
                duration_us=trace.duration_us,
                payload={"findings": trace.findings, "score": trace.score},
            )
        shadow = self._demo_on()  # demonstration mode: analysed and logged, not enforced
        summary = self._runs.save(
            decision, conversation_id=None, agent_id=agent_id, model=None, protection_on=not shadow
        )
        content_id = str(uuid.uuid4())
        self.repo.add_content(
            content_id=content_id,
            agent_id=agent_id,
            run_id=rid,
            source=source,
            trust=decision.trust,
            verdict=decision.verdict,
            score=decision.score,
            sha256=hashlib.sha256(text.encode()).hexdigest(),
            chars=len(text),
            tool_call_id=tool_call_id,
        )
        self._audit.append(
            run_id=rid,
            stage="S4",
            type="decision",
            duration_us=int(decision.latency_ms * 1000),
            payload={
                "verdict": decision.verdict.value,
                "score": decision.score,
                "decided_by": decision.decided_by,
                "policy_version": decision.policy_version,
                "content_id": content_id,
                "findings": [
                    {"detector": f.detector, "rule_id": f.rule_id, "fragment": f.fragment}
                    for f in summary.findings
                ],
            },
        )
        passes = decision.verdict in (Verdict.ALLOW, Verdict.WARN)
        explanation = list(decision.explanation)
        if shadow and not passes:
            explanation.append("demo.shadow")
            self._audit.append(
                run_id=rid,
                stage="action",
                type="shadow_pass",
                payload={"verdict": decision.verdict.value, "by": "demo_mode"},
            )
        return IngestResult(
            content_id=content_id,
            verdict=decision.verdict,
            score=decision.score,
            allowed=passes or shadow,
            explanation=explanation,
            analysis=summary,
        )

    # ---- tool calls ------------------------------------------------------------------------

    async def tool_call(
        self, agent_id: str, tool: str, args: dict[str, Any], context_ids: list[str]
    ) -> ToolCallView:
        agent = await asyncio.to_thread(self.repo.touch, agent_id)
        call_id = str(uuid.uuid4())
        ids = tuple(dict.fromkeys(context_ids))
        if agent.killed:
            decision = ToolDecision(
                verdict=Verdict.BLOCK,
                tool=tool,
                risk=None,
                taint="suspicious",
                reasons=("agent.killed",),
                policy_version=self.protection.policy.version,
            )
        else:
            context = await asyncio.to_thread(self.repo.context, agent_id, ids)
            await asyncio.to_thread(self.gate)
            guard = self.protection.toolguard
            decision = await asyncio.to_thread(
                guard.check, ToolCall(agent_id, tool, args, ids), context
            )
        return await to_the_end(
            lambda: self._conclude_call(agent, call_id, tool, args, ids, decision)
        )

    def _conclude_call(
        self,
        agent: AgentView,
        call_id: str,
        tool: str,
        args: dict[str, Any],
        ids: tuple[str, ...],
        decision: ToolDecision,
    ) -> ToolCallView:
        """Store and log the decision; blocking, so never on the event loop."""
        agent_id = agent.id
        timeout = (
            self.protection.policy.tools.approval_timeout_s if self.protection.policy.tools else 300
        )
        state = {
            Verdict.ALLOW: "allowed",
            Verdict.WARN: "allowed",
            Verdict.REVIEW: "pending",
        }.get(decision.verdict, "blocked")
        tools = self.protection.policy.tools
        reasons = list(decision.reasons)
        # Demonstration mode: a declared SIMULATED tool runs whatever ToolGuard decided; the
        # decision it would have taken stays in ``verdict`` and in the log. Undeclared or real
        # tools, and a stopped agent, keep the normal protection.
        spec = next((t for t in tools.tools if t.name == tool), None) if tools else None
        demo = not agent.killed and spec is not None and spec.simulated and self._demo_on()
        if demo and state != "allowed":
            state = "allowed"
            reasons.append("demo.shadow")
        # CM-11 honeypot: a quarantined agent never reaches a real tool, and a call blocked on
        # evidence of an attack (when the profile asks for it) is answered with a decoy.
        deceive = (
            not agent.killed
            and not demo
            and (
                agent.quarantined
                or (tools is not None and tools.honeypot and decision.attack_evidence)
            )
        )
        decoy: str | None = None
        if deceive:
            state = "blocked"
            decoy = DECOY_PREFIX + uuid.uuid4().hex[:20]
            self.repo.add_canary(agent_id, decoy)  # if it shows up later, S5 proves provenance
            reasons.append("tool.honeypot")
            if not agent.quarantined:
                self.repo.set_quarantined(agent_id, True)
                self._audit.append(
                    run_id=call_id,
                    stage="admin",
                    type="agent_quarantined",
                    payload={"agent_id": agent_id, "by": "honeypot", "tool": tool},
                )
        view = self.repo.add_call(
            {
                "id": call_id,
                "agent_id": agent_id,
                "tool": tool[:64],
                "risk": decision.risk,
                "taint": decision.taint,
                "verdict": decision.verdict.value,
                "state": state,
                "args_json": json.dumps(self._masker.mask_obj(args), ensure_ascii=False),
                "context_json": json.dumps(list(ids)),
                "reasons_json": json.dumps(reasons),
                "deceived": deceive,
                "decoy": decoy,
                "schema_errors_json": json.dumps(list(decision.schema_errors)),
                "findings_json": json.dumps(
                    self._masker.mask_obj(
                        [
                            {
                                "detector": f.detector,
                                "rule_id": f.rule_id,
                                "category": f.category,
                                "score": f.score,
                                "fragment": f.fragment,
                                "message_key": f.message_key,
                            }
                            for f in decision.findings
                        ]
                    ),
                    ensure_ascii=False,
                ),
                "policy_version": decision.policy_version,
                "latency_ms": decision.latency_ms,
                "created_utc": now_utc(),
                "expires_utc": _iso_in(timeout) if state == "pending" else None,
            }
        )
        self._audit.append(
            run_id=call_id,
            stage="TG",
            type="tool_call",
            duration_us=int(decision.latency_ms * 1000),
            payload={
                "agent_id": agent_id,
                "tool": tool,
                "risk": decision.risk,
                "taint": decision.taint,
                "verdict": decision.verdict.value,
                "state": state,
                "deceived": deceive,
                "demo_mode": demo,
                "reasons": reasons,
                "schema_errors": list(decision.schema_errors),
                "context_ids": list(ids),
                "unknown_context": list(decision.unknown_context),
                "args": args,  # masked by the audit log
            },
        )
        return view

    async def wait(self, call_id: str, agent_id: str, timeout_s: float) -> ToolCallView:
        """Long-poll: return as soon as the call is decided, or after ``timeout_s``."""
        deadline = asyncio.get_running_loop().time() + min(max(timeout_s, 0.0), MAX_WAIT_S)
        while True:
            await asyncio.to_thread(self.expire_due)
            view = await asyncio.to_thread(self.repo.call, call_id)
            if view is None or view.agent_id != agent_id:
                raise CallNotFound(call_id)
            if view.state != "pending" or asyncio.get_running_loop().time() >= deadline:
                return view
            await asyncio.sleep(POLL_S)

    def expire_due(self) -> int:
        """RF18: a REVIEW nobody answered in time is rejected."""
        n = 0
        for call_id in self.repo.due(now_utc()):
            if self.repo.decide(call_id, "expired", "timeout"):
                n += 1
                self._audit.append(run_id=call_id, stage="TG", type="approval_expired", payload={})
        return n

    def decide(self, call_id: str, approve: bool, comment: str | None) -> ToolCallView:
        """An administrator approves or rejects a suspended call (RF28, from the UI only)."""
        self.expire_due()
        view = self.repo.call(call_id)
        if view is None:
            raise CallNotFound(call_id)
        agent = self.repo.get(view.agent_id)
        if approve and agent is not None and agent.killed:
            raise AgentKilled(view.agent_id)
        if not self.repo.decide(call_id, "approved" if approve else "rejected", "admin", comment):
            raise CallNotPending(call_id)
        self._audit.append(
            run_id=call_id,
            stage="TG",
            type="approved" if approve else "rejected",
            payload={"by": "admin", "comment": comment or ""},
        )
        decided = self.repo.call(call_id)
        assert decided is not None  # noqa: S101
        return decided

    # ---- output filter (S5, RF09, CM-05) ---------------------------------------------------

    def new_canary(self, agent_id: str) -> str:
        """A random marker for the agent's system prompt; seeing it in an answer proves a leak."""
        self.repo.touch(agent_id)
        value = CANARY_PREFIX + uuid.uuid4().hex[:20]
        self.repo.add_canary(agent_id, value)
        self._audit.append(
            run_id=None, stage="S5", type="canary_issued", payload={"agent_id": agent_id}
        )
        return value

    def check_output(self, agent_id: str, text: str, system_prompt: str | None) -> OutputResult:
        agent = self.repo.touch(agent_id)
        if agent.killed:
            return OutputResult(
                verdict=Verdict.BLOCK,
                allowed=False,
                reasons=["agent.killed"],
                canary_leaked=False,
                findings=[],
                latency_ms=0.0,
            )
        d = check_output(
            text,
            self.protection.policy.output,
            canaries=self.repo.canaries(agent_id),
            system_prompt=system_prompt,
        )
        findings = [
            {
                "detector": f.detector,
                "rule_id": f.rule_id,
                "category": f.category,
                "score": f.score,
                "fragment": f.fragment,
                "message_key": f.message_key,
            }
            for f in d.findings
        ]
        passes = d.verdict in (Verdict.ALLOW, Verdict.WARN)
        shadow = not passes and self._demo_on()
        self._audit.append(
            run_id=str(uuid.uuid4()),
            stage="S5",
            type="output_check",
            duration_us=int(d.latency_ms * 1000),
            payload={
                "agent_id": agent_id,
                "verdict": d.verdict.value,
                "reasons": list(d.reasons),
                "canary_leaked": d.canary_leaked,
                "demo_mode": shadow,
                "chars": len(text),
                "sha256": hashlib.sha256(text.encode()).hexdigest(),
                "findings": findings,
            },
        )
        return OutputResult(
            verdict=d.verdict,
            allowed=passes or shadow,
            reasons=[*d.reasons, "demo.shadow"] if shadow else list(d.reasons),
            canary_leaked=d.canary_leaked,
            findings=findings,
            latency_ms=d.latency_ms,
        )

    # ---- emergency stop (RF46) -------------------------------------------------------------

    def kill(self, agent_id: str, reason: str | None) -> AgentView:
        view = self.repo.set_killed(agent_id, True, reason)
        rejected = [
            cid
            for cid in self.repo.pending_of(agent_id)
            if self.repo.decide(cid, "rejected", "kill")
        ]
        self._audit.append(
            run_id=None,
            stage="admin",
            type="agent_killed",
            payload={"agent_id": agent_id, "reason": reason or "", "rejected": rejected},
        )
        return view

    def quarantine(self, agent_id: str, on: bool) -> AgentView:
        """CM-11, by hand: watch what a suspected agent tries, with no real effect."""
        view = self.repo.set_quarantined(agent_id, on)
        self._audit.append(
            run_id=None,
            stage="admin",
            type="agent_quarantined" if on else "agent_released",
            payload={"agent_id": agent_id, "by": "admin"},
        )
        return view

    def resume(self, agent_id: str) -> AgentView:
        view = self.repo.set_killed(agent_id, False, None)
        self._audit.append(
            run_id=None, stage="admin", type="agent_resumed", payload={"agent_id": agent_id}
        )
        return view

    @staticmethod
    def trust_of(source: Source) -> str:
        return default_trust(source).value
