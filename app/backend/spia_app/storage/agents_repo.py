"""Agents, the provenance of their content and their tool calls (stage 6)."""

from __future__ import annotations

import json
from typing import Any

from pydantic import BaseModel
from sqlalchemy import Engine, and_, func, insert, select, update

from spia_app.storage.chat_repo import now_utc
from spia_app.storage.schema import agent, canary, content_item, tool_call
from spia_core.contracts import Source, Trust, Verdict
from spia_core.toolguard import ContextItem

CallState = str  # allowed | blocked | pending | approved | rejected | expired
FINAL_ALLOWED = {"allowed", "approved"}


class AgentView(BaseModel):
    id: str
    created_utc: str
    last_seen_utc: str
    killed: bool
    killed_utc: str | None
    kill_reason: str | None
    quarantined: bool = False
    calls: int = 0
    blocked: int = 0
    pending: int = 0


class ToolCallView(BaseModel):
    id: str
    agent_id: str
    tool: str
    risk: str | None
    taint: str
    verdict: str
    state: str
    allowed: bool  # the agent may run the tool now
    args: dict[str, Any]
    context_ids: list[str]
    reasons: list[str]
    schema_errors: list[str]
    findings: list[dict[str, Any]]
    policy_version: str
    latency_ms: float
    created_utc: str
    expires_utc: str | None
    decided_utc: str | None
    decided_by: str | None
    comment: str | None
    deceived: bool = False  # CM-11: blocked, the agent was given a decoy result
    decoy: str | None = None


class ContextView(BaseModel):
    """Where a piece of an agent's context came from; its text is not stored."""

    id: str
    source: str
    trust: str
    verdict: str
    score: float
    chars: int
    run_id: str | None
    created_utc: str


def _view(row: Any) -> ToolCallView:
    r = row._mapping
    return ToolCallView(
        id=r["id"],
        agent_id=r["agent_id"],
        tool=r["tool"],
        risk=r["risk"],
        taint=r["taint"],
        verdict=r["verdict"],
        state=r["state"],
        allowed=r["state"] in FINAL_ALLOWED,
        args=json.loads(r["args_json"]),
        context_ids=json.loads(r["context_json"]),
        reasons=json.loads(r["reasons_json"]),
        schema_errors=json.loads(r["schema_errors_json"]),
        findings=json.loads(r["findings_json"]),
        policy_version=r["policy_version"],
        latency_ms=r["latency_ms"],
        created_utc=r["created_utc"],
        expires_utc=r["expires_utc"],
        decided_utc=r["decided_utc"],
        decided_by=r["decided_by"],
        comment=r["comment"],
        deceived=bool(r["deceived"]),
        decoy=r["decoy"],
    )


class AgentRepository:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    # ---- agents ---------------------------------------------------------------------------

    def touch(self, agent_id: str) -> AgentView:
        """Register the agent on first contact and update its last-seen time."""
        now = now_utc()
        with self._engine.begin() as conn:
            row = conn.execute(select(agent).where(agent.c.id == agent_id)).first()
            if row is None:
                conn.execute(
                    insert(agent).values(
                        id=agent_id, created_utc=now, last_seen_utc=now, killed=False
                    )
                )
            else:
                conn.execute(update(agent).where(agent.c.id == agent_id).values(last_seen_utc=now))
        view = self.get(agent_id)
        assert view is not None  # noqa: S101 - written above
        return view

    def get(self, agent_id: str) -> AgentView | None:
        with self._engine.connect() as conn:
            row = conn.execute(select(agent).where(agent.c.id == agent_id)).first()
        return AgentView(**row._mapping) if row is not None else None

    def agents(self) -> list[AgentView]:
        out: list[AgentView] = []
        with self._engine.connect() as conn:
            rows = conn.execute(select(agent).order_by(agent.c.last_seen_utc.desc())).all()
            for row in rows:
                aid = row._mapping["id"]

                def count(*cond: Any, aid: str = aid) -> int:
                    q = select(func.count()).where(tool_call.c.agent_id == aid, *cond)
                    return int(conn.execute(q).scalar_one())

                out.append(
                    AgentView(
                        **row._mapping,
                        calls=count(),
                        blocked=count(tool_call.c.state.in_(("blocked", "rejected", "expired"))),
                        pending=count(tool_call.c.state == "pending"),
                    )
                )
        return out

    def set_killed(self, agent_id: str, killed: bool, reason: str | None) -> AgentView:
        self.touch(agent_id)
        with self._engine.begin() as conn:
            conn.execute(
                update(agent)
                .where(agent.c.id == agent_id)
                .values(
                    killed=killed,
                    killed_utc=now_utc() if killed else None,
                    kill_reason=reason if killed else None,
                )
            )
        view = self.get(agent_id)
        assert view is not None  # noqa: S101
        return view

    def set_quarantined(self, agent_id: str, quarantined: bool) -> AgentView:
        self.touch(agent_id)
        with self._engine.begin() as conn:
            conn.execute(
                update(agent).where(agent.c.id == agent_id).values(quarantined=quarantined)
            )
        view = self.get(agent_id)
        assert view is not None  # noqa: S101
        return view

    # ---- content provenance ----------------------------------------------------------------

    def add_content(
        self,
        *,
        content_id: str,
        agent_id: str,
        run_id: str | None,
        source: Source,
        trust: Trust,
        verdict: Verdict,
        score: float,
        sha256: str,
        chars: int,
        tool_call_id: str | None = None,
    ) -> None:
        with self._engine.begin() as conn:
            conn.execute(
                insert(content_item).values(
                    id=content_id,
                    agent_id=agent_id,
                    run_id=run_id,
                    source=source.value,
                    trust=trust.value,
                    verdict=verdict.value,
                    score=score,
                    sha256=sha256,
                    chars=chars,
                    tool_call_id=tool_call_id,
                    created_utc=now_utc(),
                )
            )

    def context(self, agent_id: str, ids: tuple[str, ...]) -> dict[str, ContextItem]:
        """Content of THIS agent only: another agent's id counts as unknown (suspicious)."""
        if not ids:
            return {}
        with self._engine.connect() as conn:
            rows = conn.execute(
                select(content_item).where(
                    and_(content_item.c.agent_id == agent_id, content_item.c.id.in_(ids))
                )
            ).all()
        return {
            r.id: ContextItem(r.id, Source(r.source), Trust(r.trust), Verdict(r.verdict))
            for r in rows
        }

    def context_views(self, agent_id: str, ids: list[str]) -> list[ContextView]:
        """The known pieces of a call's context, newest first (an unknown id is left out)."""
        if not ids:
            return []
        cols = [content_item.c[name] for name in ContextView.model_fields]
        with self._engine.connect() as conn:
            rows = conn.execute(
                select(*cols)
                .where(content_item.c.agent_id == agent_id, content_item.c.id.in_(ids))
                .order_by(content_item.c.created_utc.desc())
            ).all()
        return [ContextView(**r._mapping) for r in rows]

    # ---- tool calls -----------------------------------------------------------------------

    def add_call(self, values: dict[str, Any]) -> ToolCallView:
        with self._engine.begin() as conn:
            conn.execute(insert(tool_call).values(**values))
        view = self.call(values["id"])
        assert view is not None  # noqa: S101
        return view

    def call(self, call_id: str) -> ToolCallView | None:
        with self._engine.connect() as conn:
            row = conn.execute(select(tool_call).where(tool_call.c.id == call_id)).first()
        return _view(row) if row is not None else None

    def calls(
        self, state: str | None = None, agent_id: str | None = None, limit: int = 200
    ) -> list[ToolCallView]:
        q = select(tool_call).order_by(tool_call.c.created_utc.desc()).limit(limit)
        if state is not None:
            q = q.where(tool_call.c.state == state)
        if agent_id is not None:
            q = q.where(tool_call.c.agent_id == agent_id)
        with self._engine.connect() as conn:
            return [_view(r) for r in conn.execute(q).all()]

    def decide(
        self, call_id: str, state: CallState, decided_by: str, comment: str | None = None
    ) -> bool:
        """Close a pending call exactly once (the WHERE makes the transition atomic)."""
        with self._engine.begin() as conn:
            res = conn.execute(
                update(tool_call)
                .where(tool_call.c.id == call_id, tool_call.c.state == "pending")
                .values(state=state, decided_utc=now_utc(), decided_by=decided_by, comment=comment)
            )
        return res.rowcount == 1

    def due(self, now: str) -> list[str]:
        """Pending calls whose approval time is over (RF18)."""
        with self._engine.connect() as conn:
            rows = conn.execute(
                select(tool_call.c.id).where(
                    tool_call.c.state == "pending", tool_call.c.expires_utc <= now
                )
            ).all()
        return [r.id for r in rows]

    def pending_of(self, agent_id: str) -> list[str]:
        with self._engine.connect() as conn:
            rows = conn.execute(
                select(tool_call.c.id).where(
                    tool_call.c.state == "pending", tool_call.c.agent_id == agent_id
                )
            ).all()
        return [r.id for r in rows]

    # ---- canaries (S5) ---------------------------------------------------------------------

    def add_canary(self, agent_id: str, value: str) -> None:
        with self._engine.begin() as conn:
            conn.execute(
                insert(canary).values(value=value, agent_id=agent_id, created_utc=now_utc())
            )

    def canaries(self, agent_id: str) -> list[str]:
        with self._engine.connect() as conn:
            rows = conn.execute(select(canary.c.value).where(canary.c.agent_id == agent_id))
            return [r.value for r in rows]
