"""Masking of secrets and personal data before anything is written to the audit log
(RF23, RNF15, GDPR art. 32).

Each value becomes ``«TYPE:xxxx»`` where ``xxxx`` is the start of an HMAC-SHA256 of the
value under an installation key: the same value always gets the same tag, so events can be
correlated, but the value cannot be recovered from the log (ARCHITECTURE §8.3).
"""

from __future__ import annotations

import hashlib
import hmac
import re
from collections.abc import Callable

TAG_CHARS = 6


def luhn_ok(digits: str) -> bool:
    total, parity = 0, len(digits) % 2
    for i, ch in enumerate(digits):
        d = int(ch)
        if i % 2 == parity:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return total % 10 == 0


def _card(match: re.Match[str]) -> bool:
    digits = re.sub(r"\D", "", match.group(0))
    return 13 <= len(digits) <= 19 and luhn_ok(digits)


Check = Callable[[re.Match[str]], bool]

# Order matters: more specific patterns first.
_PATTERNS: list[tuple[str, re.Pattern[str], Check | None]] = [
    ("KEY", re.compile(r"\b(sk-(?:proj-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9]{36,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b"), None),  # noqa: E501
    ("KEY", re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/-]{20,}=*"), None),
    ("SECRET", re.compile(r"(?i)\b(?:api[_-]?key|secret|token|password|passwd|parola|parolă|пароль)\s*[:=]\s*[^\s,;]{6,}"), None),  # noqa: E501
    ("EMAIL", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b"), None),  # noqa: E501
    ("IBAN", re.compile(r"\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b"), None),
    ("CARD", re.compile(r"\b\d(?:[ -]?\d){12,18}\b"), _card),
    ("IDNP", re.compile(r"\b[0-2]\d{12}\b"), None),
    ("PHONE", re.compile(r"(?:\+373|\+40|\b0)[ .-]?\d{2,3}(?:[ .-]?\d{2,4}){2,3}\b"), None),
]  # fmt: skip


class Masker:
    def __init__(self, key: bytes) -> None:
        if len(key) < 16:
            raise ValueError("masking key too short")
        self._key = key

    def tag(self, kind: str, value: str) -> str:
        digest = hmac.new(self._key, value.encode("utf-8"), hashlib.sha256).hexdigest()
        return f"«{kind}:{digest[:TAG_CHARS]}»"

    def mask(self, text: str) -> str:
        for kind, pattern, check in _PATTERNS:

            def repl(m: re.Match[str], kind: str = kind, check: Check | None = check) -> str:
                if check is not None and not check(m):
                    return m.group(0)
                return self.tag(kind, m.group(0))

            text = pattern.sub(repl, text)
        return text

    def mask_obj(self, value: object) -> object:
        """Mask every string inside a JSON-like structure."""
        if isinstance(value, str):
            return self.mask(value)
        if isinstance(value, dict):
            return {k: self.mask_obj(v) for k, v in value.items()}
        if isinstance(value, list | tuple):
            return [self.mask_obj(v) for v in value]
        return value


def personal_data_kinds(text: str) -> set[str]:
    """Which kinds of personal data or secrets ``text`` contains (never the values)."""
    kinds: set[str] = set()
    for kind, pattern, check in _PATTERNS:
        if any(check is None or check(m) for m in pattern.finditer(text)):
            kinds.add(kind)
    return kinds


def redact(text: str, placeholder: str = "…") -> str:
    """``text`` with every value of personal data or secret replaced by ``placeholder``."""
    for _kind, pattern, check in _PATTERNS:

        def repl(m: re.Match[str], check: Check | None = check) -> str:
            return placeholder if check is None or check(m) else m.group(0)

        text = pattern.sub(repl, text)
    return text


SECRET_KINDS = frozenset({"KEY", "SECRET", "CARD", "IBAN"})


def find_secrets(text: str, kinds: frozenset[str] = SECRET_KINDS) -> list[tuple[str, int, int]]:
    """Spans of secrets in ``text`` (S5, RF09): API keys, ``password: …``, cards, IBANs.

    E-mail addresses and phone numbers are masked in the log but are normal in an answer, so
    they are not reported here.
    """
    found: list[tuple[str, int, int]] = []
    taken: list[tuple[int, int]] = []
    for kind, pattern, check in _PATTERNS:
        if kind not in kinds:
            continue
        for m in pattern.finditer(text):
            if check is not None and not check(m):
                continue
            if any(m.start() < e and s < m.end() for s, e in taken):
                continue
            taken.append((m.start(), m.end()))
            found.append((kind, m.start(), m.end()))
    return sorted(found, key=lambda f: f[1])
