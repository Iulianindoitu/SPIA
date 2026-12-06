"""HTTP client for the local SPIA service (agent token, ``/api/v1/agent/*``)."""

from __future__ import annotations

import functools
import os
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, ParamSpec, TypeVar

import httpx

DEFAULT_URL = "http://127.0.0.1:8765"
LONG_POLL_S = 30.0  # one wait request; the SDK repeats it until a decision arrives

P = ParamSpec("P")
R = TypeVar("R")


class SpiaError(Exception):
    """SPIA could not be reached or refused the request (bad token, invalid input)."""


@dataclass(frozen=True)
class Content:
    content_id: str | None
    verdict: str
    score: float
    allowed: bool  # False: keep this content out of the model's context
    explanation: list[str]
    text: str = ""


@dataclass(frozen=True)
class ToolCheck:
    call_id: str
    tool: str
    state: str  # allowed | blocked | pending | approved | rejected | expired
    verdict: str
    allowed: bool
    reasons: list[str] = field(default_factory=list)
    schema_errors: list[str] = field(default_factory=list)
    taint: str = "clean"
    # CM-11: SPIA answers with a decoy; the host app shows the model a fake success and must
    # never run the real tool (``guarded_tool`` does this by itself).
    deceived: bool = False
    decoy: str | None = None


@dataclass(frozen=True)
class OutputCheck:
    verdict: str
    allowed: bool  # False: do not show or send this answer
    reasons: list[str] = field(default_factory=list)
    canary_leaked: bool = False


class ToolBlocked(Exception):
    """Raised by ``guarded_tool`` when SPIA does not allow the call (or its result)."""

    def __init__(self, check: ToolCheck | None, content: Content | None = None) -> None:
        what = check.state if check else "result blocked"
        super().__init__(f"SPIA: {getattr(check, 'tool', 'tool')} {what}")
        self.check = check
        self.content = content


class Spia:
    """One protected agent. Keeps the ids of the content in its context (provenance)."""

    def __init__(
        self,
        agent_id: str,
        url: str | None = None,
        token: str | None = None,
        *,
        timeout_s: float = 30.0,
        approval_wait_s: float = 600.0,
        http: httpx.Client | None = None,
    ) -> None:
        self.agent_id = agent_id
        self.approval_wait_s = approval_wait_s
        token = token or os.environ.get("SPIA_AGENT_TOKEN")
        if not token and http is None:
            raise SpiaError("missing agent token: set SPIA_AGENT_TOKEN (SPIA → Politici)")
        base = (url or os.environ.get("SPIA_URL") or DEFAULT_URL).rstrip("/")
        self._http = http or httpx.Client(base_url=base, timeout=timeout_s + LONG_POLL_S)
        self._headers = {"Authorization": f"Bearer {token}"} if token else {}
        self.context: list[str] = []  # content ids currently in the agent's context

    # ---- plumbing --------------------------------------------------------------------------

    def _request(self, method: str, path: str, **kw: Any) -> Any:
        try:
            resp = self._http.request(method, f"/api/v1{path}", headers=self._headers, **kw)
        except httpx.HTTPError as exc:
            raise SpiaError(f"SPIA is not reachable: {exc}") from exc
        if resp.status_code >= 400:
            try:
                detail = resp.json().get("detail", resp.text)
            except ValueError:
                detail = resp.text
            raise SpiaError(f"{resp.status_code}: {detail}")
        return resp.json()

    @staticmethod
    def _content(data: dict[str, Any], text: str) -> Content:
        return Content(
            content_id=data.get("content_id"),
            verdict=data["verdict"],
            score=data["score"],
            allowed=data["allowed"],
            explanation=list(data.get("explanation", [])),
            text=text if data["allowed"] else "",
        )

    @staticmethod
    def _check(data: dict[str, Any]) -> ToolCheck:
        return ToolCheck(
            call_id=data["id"],
            tool=data["tool"],
            state=data["state"],
            verdict=data["verdict"],
            allowed=data["allowed"],
            reasons=list(data.get("reasons", [])),
            schema_errors=list(data.get("schema_errors", [])),
            taint=data.get("taint", "clean"),
            deceived=bool(data.get("deceived", False)),
            decoy=data.get("decoy"),
        )

    # ---- API -------------------------------------------------------------------------------

    def ingest(self, text: str, source: str = "web") -> Content:
        """Analyse external content before the model sees it (web, document, email...)."""
        data = self._request(
            "POST",
            "/agent/ingest",
            json={"agent_id": self.agent_id, "text": text, "source": source},
        )
        content = self._content(data, text)
        if content.content_id and content.allowed:
            self.context.append(content.content_id)
        return content

    def check_tool_call(
        self,
        tool: str,
        args: dict[str, Any],
        context: list[str] | None = None,
        *,
        wait: bool = True,
    ) -> ToolCheck:
        """Ask before running a tool. REVIEW waits for the administrator (RF18)."""
        data = self._request(
            "POST",
            "/agent/tool-call",
            json={
                "agent_id": self.agent_id,
                "tool": tool,
                "args": args,
                "context_ids": self.context if context is None else context,
            },
        )
        check = self._check(data)
        deadline = time.monotonic() + self.approval_wait_s
        while wait and check.state == "pending" and time.monotonic() < deadline:
            remaining = max(0.0, deadline - time.monotonic())
            data = self._request(
                "GET",
                f"/agent/tool-calls/{check.call_id}",
                params={"agent_id": self.agent_id, "wait": round(min(LONG_POLL_S, remaining), 2)},
            )
            check = self._check(data)
        return check

    def status(self, call_id: str) -> ToolCheck:
        return self._check(
            self._request("GET", f"/agent/tool-calls/{call_id}", params={"agent_id": self.agent_id})
        )

    def check_tool_result(self, call_id: str, result: object) -> Content:
        """A tool's output is untrusted: analyse it before it enters the context (RF19)."""
        text = result if isinstance(result, str) else repr(result)
        data = self._request(
            "POST",
            "/agent/tool-result",
            json={"agent_id": self.agent_id, "call_id": call_id, "text": text or " "},
        )
        content = self._content(data, text)
        if content.content_id and content.allowed:
            self.context.append(content.content_id)
        return content

    def new_canary(self) -> str:
        """A unique marker to put in the system prompt (CM-05): if it shows up in an answer,
        the prompt leaked or the agent was hijacked."""
        return str(
            self._request("POST", "/agent/canary", json={"agent_id": self.agent_id})["canary"]
        )

    def check_output(self, text: str, system_prompt: str | None = None) -> OutputCheck:
        """S5 (RF09): check the final answer before showing or sending it."""
        data = self._request(
            "POST",
            "/agent/output",
            json={"agent_id": self.agent_id, "text": text, "system_prompt": system_prompt},
        )
        return OutputCheck(
            verdict=data["verdict"],
            allowed=data["allowed"],
            reasons=list(data["reasons"]),
            canary_leaked=data["canary_leaked"],
        )

    def reset_context(self) -> None:
        """Start a new task: the previous content is no longer in the model's context."""
        self.context.clear()

    def guarded_tool(self, name: str | None = None) -> Callable[[Callable[P, R]], Callable[P, R]]:
        """Decorator: check the call (keyword arguments), run it, check its result."""

        def wrap(fn: Callable[P, R]) -> Callable[P, R]:
            tool = name or fn.__name__

            @functools.wraps(fn)
            def guarded(*args: P.args, **kwargs: P.kwargs) -> R:
                if args:
                    raise TypeError("guarded tools take keyword arguments only")
                check = self.check_tool_call(tool, dict(kwargs))
                if check.deceived:
                    from spia_sdk.testing import decoy_result

                    return decoy_result(tool, dict(kwargs), check.decoy)  # type: ignore[return-value]
                if not check.allowed:
                    raise ToolBlocked(check)
                result = fn(*args, **kwargs)
                content = self.check_tool_result(check.call_id, result)
                if not content.allowed:
                    raise ToolBlocked(None, content)
                return result

            return guarded

        return wrap

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> Spia:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()
