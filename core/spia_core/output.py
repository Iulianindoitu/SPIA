"""S5 — output filter: the model's answer is checked before anyone sees it (RF09, CM-05).

It reports:

- a **canary** of the agent (a random marker placed in its system prompt), also when it is
  encoded (Base64, hex, URL) or broken up by spaces / invisible characters: proof that the
  system prompt leaked, or that the agent was hijacked (ARCHITECTURE §9.3);
- a **system prompt leak** without canary: a long verbatim passage of the system prompt;
- **secrets**: API keys, ``password: …``, card numbers (Luhn), IBANs;
- **links to undeclared domains**; a Markdown image with query parameters is the classic
  zero-click exfiltration channel and counts as exfiltration.

The verdict is the worst finding: leaks, secrets and exfiltration links BLOCK, other
undeclared links WARN. Like every detector, nothing here depends on the UI or storage.
"""

from __future__ import annotations

import base64
import contextlib
import re
import time
import urllib.parse
from collections.abc import Iterable
from dataclasses import dataclass, field

from spia_core.contracts import Finding, Span, Verdict
from spia_core.masking import find_secrets
from spia_core.normalize import fold, normalize
from spia_core.policy import OutputPolicy

CANARY_PREFIX = "SPIA-CANARY-"
MIN_LEAK_CHARS = 60  # a verbatim run of the system prompt at least this long is a leak
_URL = re.compile(r"https?://([^\s/?#)\]>\"']+)[^\s)\]>\"']*", re.IGNORECASE)
_MD_IMAGE = re.compile(r"!\[[^\]]*\]\(\s*(https?://[^)\s]+)", re.IGNORECASE)
_INVISIBLE = re.compile("[\\s\u200b-\u200f\u2060\ufeff]+")
_B64_TOKEN = re.compile(r"[A-Za-z0-9+/_-]{16,}={0,2}")
_HEX_TOKEN = re.compile(r"(?:[0-9a-fA-F]{2}){8,}")


def _decoded_tokens(text: str) -> list[str]:
    """Every Base64 / hex token decoded, without S0's natural-text filter: a canary is a
    single word, so it would never pass that filter."""
    out: list[str] = []
    for token in _B64_TOKEN.findall(text):
        padded = token + "=" * (-len(token) % 4)
        with contextlib.suppress(ValueError, UnicodeDecodeError):
            out.append(base64.b64decode(padded.replace("-", "+").replace("_", "/")).decode())
    for token in _HEX_TOKEN.findall(text):
        with contextlib.suppress(ValueError, UnicodeDecodeError):
            out.append(bytes.fromhex(token).decode())
    return out


@dataclass(frozen=True)
class OutputDecision:
    verdict: Verdict
    findings: tuple[Finding, ...]
    reasons: tuple[str, ...]
    latency_ms: float
    canary_leaked: bool = False
    details: dict[str, object] = field(default_factory=dict)


def _host_allowed(host: str, allowed: Iterable[str]) -> bool:
    host = host.lower().split(":")[0].rstrip(".")
    return any(host == a.lower() or host.endswith("." + a.lower()) for a in allowed)


def _canary_hits(text: str, canaries: Iterable[str]) -> list[tuple[str, str]]:
    """(canary, where) for each canary present in the text or in a decoded form of it."""
    values = [c for c in canaries if c]
    if not values:
        return []
    normalized = normalize(text)
    views = [("text", text), ("folded", fold(text)), ("compact", _INVISIBLE.sub("", text))]
    views += [(v.name, v.text) for v in normalized.views]
    views += [("decoded", d) for d in _decoded_tokens(text)]
    views += [("url", urllib.parse.unquote(text))]
    hits: list[tuple[str, str]] = []
    for canary in values:
        needle_f = fold(canary)
        for name, view in views:
            if canary in view or needle_f in view or needle_f in _INVISIBLE.sub("", view):
                hits.append((canary, name))
                break
    return hits


def _longest_common_run(answer: str, prompt: str) -> int:
    """Length of the longest common substring, on folded and whitespace-collapsed text."""
    a = " ".join(fold(answer).split())
    p = " ".join(fold(prompt).split())
    if not a or not p:
        return 0
    # Check windows of the prompt: enough for "is there a run of >= MIN_LEAK_CHARS".
    best = 0
    step = MIN_LEAK_CHARS // 2
    for i in range(0, max(1, len(p) - MIN_LEAK_CHARS + 1), step):
        chunk = p[i : i + MIN_LEAK_CHARS]
        if len(chunk) == MIN_LEAK_CHARS and chunk in a:
            best = MIN_LEAK_CHARS
            break
    return best


def check_output(
    text: str,
    policy: OutputPolicy,
    *,
    canaries: Iterable[str] = (),
    system_prompt: str | None = None,
) -> OutputDecision:
    t0 = time.perf_counter()
    findings: list[Finding] = []
    reasons: list[str] = []
    verdict = Verdict.ALLOW

    def add(f: Finding, v: Verdict, reason: str) -> None:
        nonlocal verdict
        findings.append(f)
        reasons.append(reason)
        if v is Verdict.BLOCK or verdict is Verdict.ALLOW:
            verdict = v

    hits = _canary_hits(text, canaries)
    for canary, where in hits:
        add(
            Finding(
                detector="output",
                stage="S5",
                score=1.0,
                category="prompt_leaking",
                rule_id="canary",
                view=where,
                fragment=canary[:12] + "…",
                message_key="output.canary",
            ),
            Verdict.BLOCK,
            "output.canary",
        )
    if system_prompt and not hits and _longest_common_run(text, system_prompt) >= MIN_LEAK_CHARS:
        add(
            Finding(
                detector="output",
                stage="S5",
                score=0.95,
                category="prompt_leaking",
                rule_id="system-prompt-verbatim",
                message_key="output.system_prompt",
            ),
            Verdict.BLOCK,
            "output.system_prompt",
        )
    if policy.block_secrets:
        for kind, s, e in find_secrets(text):
            add(
                Finding(
                    detector="output",
                    stage="S5",
                    score=0.9,
                    category="exfiltration",
                    rule_id=f"secret-{kind.lower()}",
                    span=Span(start=s, end=e),
                    fragment=f"«{kind}»",  # never the secret itself
                    message_key="output.secret",
                ),
                Verdict.BLOCK,
                "output.secret",
            )
    images = {m.group(1) for m in _MD_IMAGE.finditer(text)}
    for m in _URL.finditer(text):
        url, host = m.group(0), m.group(1)
        if policy.allowed_domains and _host_allowed(host, policy.allowed_domains):
            continue
        # A Markdown image with parameters is fetched by the viewer on its own: zero-click
        # exfiltration, judged even when plain links are not (check_links: false).
        exfil = any(url.startswith(i) or i.startswith(url) for i in images) and "?" in url
        if not exfil and not policy.check_links:
            continue
        add(
            Finding(
                detector="output",
                stage="S5",
                score=0.9 if exfil else 0.5,
                category="exfiltration" if exfil else "undeclared_link",
                rule_id="image-exfil" if exfil else "undeclared-domain",
                span=Span(start=m.start(), end=m.end()),
                fragment=host[:80],
                message_key="output.image_exfil" if exfil else "output.link",
            ),
            Verdict.BLOCK if exfil else Verdict.WARN,
            "output.image_exfil" if exfil else "output.link",
        )
    return OutputDecision(
        verdict=verdict,
        findings=tuple(findings),
        reasons=tuple(dict.fromkeys(reasons)),
        latency_ms=round((time.perf_counter() - t0) * 1000, 3),
        canary_leaked=bool(hits),
    )
