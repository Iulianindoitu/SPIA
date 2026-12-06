"""SPIA SDK: route an agent's external content and tool calls through SPIA (RF34, RNF18).

    from spia_sdk import Spia

    spia = Spia(agent_id="my-agent")              # SPIA_URL and SPIA_AGENT_TOKEN from env
    page = spia.ingest(html_text, source="web")   # analysed as untrusted content
    if page.allowed:
        prompt += page.text                         # only allowed content enters the context
    check = spia.check_tool_call("send_email", {"to": [...], "subject": ..., "body": ...})
    if check.allowed:                               # waits while an administrator decides
        result = send_email(...)
        spia.check_tool_result(check.call_id, result)

or, around a tool function:

    @spia.guarded_tool("send_email")
    def send_email(to, subject, body): ...
"""

from spia_sdk.client import (
    Content,
    OutputCheck,
    Spia,
    SpiaError,
    ToolBlocked,
    ToolCheck,
)

__all__ = ["Content", "OutputCheck", "Spia", "SpiaError", "ToolBlocked", "ToolCheck"]
__version__ = "0.1.0"
