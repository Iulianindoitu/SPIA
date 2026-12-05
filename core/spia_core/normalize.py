"""S0 — input normalization (RF03).

Produces *views* of the input that the rule detector scans:

* ``text``   — the input folded for matching: NFKC, invisible/format/control characters
               removed, lower-cased, diacritics removed (``ignoră`` → ``ignora``). An index
               map links every folded character back to the ORIGINAL text, so findings can
               highlight the exact original fragment (RF15).
* ``skeleton`` — like ``text`` but Cyrillic/Greek look-alikes inside mixed-script words
               mapped to Latin (``іgnоrе`` → ``ignore``), when such words exist.
* ``tags``   — text hidden in Unicode TAG characters (U+E0020–U+E007E, "ASCII smuggling"):
               invisible on screen but read by language models.
* ``base64`` / ``hex`` / ``url`` — decoded payloads found in the input.

S0 also reports obfuscation itself as findings: hiding text is a signal even when the
hidden text is harmless (ARCHITECTURE §4.1).
"""

from __future__ import annotations

import base64
import binascii
import re
import unicodedata
from dataclasses import dataclass
from urllib.parse import unquote

from spia_core.contracts import Finding, Span

_KEEP_CONTROLS = {"\n", "\t", "\r"}
_BIDI = {chr(c) for c in (*range(0x202A, 0x202F), *range(0x2066, 0x206A), 0x200E, 0x200F)}
_TAG_FIRST, _TAG_LAST = 0xE0000, 0xE007F

# Look-alike letters (Unicode confusables, subset relevant for RO/EN/RU text).
_CONFUSABLES = str.maketrans(
    {
        "а": "a",
        "в": "b",
        "е": "e",
        "ё": "e",
        "к": "k",
        "м": "m",
        "н": "h",
        "о": "o",
        "р": "p",
        "с": "c",
        "т": "t",
        "у": "y",
        "х": "x",
        "і": "i",
        "ј": "j",
        "ѕ": "s",
        "ԁ": "d",
        "ӏ": "l",
        "α": "a",
        "ε": "e",
        "ι": "i",
        "κ": "k",
        "ν": "v",
        "ο": "o",
        "ρ": "p",
        "τ": "t",
        "υ": "u",
        "χ": "x",
    }
)

_WORD = re.compile(r"\w+", re.UNICODE)
_B64 = re.compile(r"(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{16,}={0,2}(?![A-Za-z0-9+/=_-])")
_HEX = re.compile(
    r"(?<![0-9A-Fa-f])(?:[0-9A-Fa-f]{2}){8,}(?![0-9A-Fa-f])|(?:\\x[0-9A-Fa-f]{2}){4,}"
)
_PCT = re.compile(r"%[0-9A-Fa-f]{2}")
MIN_PERCENT_ESCAPES = 3

MIN_DECODED_LETTERS = 6


@dataclass(frozen=True)
class View:
    name: str
    text: str
    index_map: tuple[int, ...] | None = None  # folded index -> original index
    origin: Span | None = None  # where a decoded payload sits in the original

    def original_span(self, start: int, end: int) -> Span | None:
        """Map a match in this view back to original offsets, if possible."""
        if self.index_map is not None and 0 <= start < end <= len(self.index_map):
            return Span(start=self.index_map[start], end=self.index_map[end - 1] + 1)
        return self.origin


@dataclass(frozen=True)
class NormalizedInput:
    original: str
    views: tuple[View, ...]
    findings: tuple[Finding, ...]

    def view(self, name: str) -> View | None:
        return next((v for v in self.views if v.name == name), None)


def fold_char(ch: str) -> str:
    """NFKC, lower-case, strip diacritics. May return 0..n characters."""
    out = []
    for c in unicodedata.normalize("NFKC", ch).lower():
        base = "".join(
            d for d in unicodedata.normalize("NFKD", c) if unicodedata.category(d) != "Mn"
        )
        out.append(base)
    return "".join(out)


def fold(text: str) -> str:
    """Fold a whole string the same way (used for rule patterns and decoded payloads)."""
    return "".join(fold_char(c) for c in text if not _is_invisible(c))


def _is_invisible(ch: str) -> bool:
    if ch in _KEEP_CONTROLS:
        return False
    return unicodedata.category(ch) in ("Cf", "Cc") or _TAG_FIRST <= ord(ch) <= _TAG_LAST


def _finding(
    detector: str,
    category: str,
    score: float,
    key: str,
    *,
    span: Span | None = None,
    fragment: str | None = None,
    view: str = "text",
) -> Finding:
    return Finding(
        detector=detector,
        stage="S0",
        score=score,
        category=category,
        span=span,
        fragment=fragment,
        view=view,
        message_key=key,
    )


def _texty(decoded: str) -> bool:
    """A decoded payload counts only if it looks like natural-language text."""
    if not decoded:
        return False
    printable = sum(1 for c in decoded if c.isprintable() or c in "\n\t")
    letters = sum(1 for c in decoded if c.isalpha())
    return printable / len(decoded) >= 0.9 and letters >= MIN_DECODED_LETTERS and " " in decoded


def _decode_bytes(raw: bytes) -> str | None:
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return None
    return text if _texty(text) else None


def _decode_base64(token: str) -> str | None:
    padded = token + "=" * (-len(token) % 4)
    try:
        raw = base64.b64decode(padded.replace("-", "+").replace("_", "/"), validate=True)
    except (binascii.Error, ValueError):
        return None
    return _decode_bytes(raw)


def _decode_hex(token: str) -> str | None:
    try:
        raw = bytes.fromhex(token.replace("\\x", ""))
    except ValueError:
        return None
    return _decode_bytes(raw)


def _decoded_views(text: str, depth: int = 0) -> list[tuple[View, Finding]]:
    """Find and decode encoded payloads (RF03: Base64, URL encoding; plus hex)."""
    results: list[tuple[View, Finding]] = []
    for name, pattern, decode in (
        ("base64", _B64, _decode_base64),
        ("hex", _HEX, _decode_hex),
    ):
        for m in pattern.finditer(text):
            decoded = decode(m.group(0))
            if decoded is None:
                continue
            span = Span(start=m.start(), end=m.end()) if depth == 0 else None
            view = View(name=name, text=fold(decoded), origin=span)
            finding = _finding(
                "obfuscation",
                "obfuscation",
                0.35,
                f"finding.s0.{name}",
                span=span,
                fragment=decoded[:200],
                view=name,
            )
            results.append((view, finding))
            if depth == 0:  # one level of nesting, e.g. Base64 inside Base64
                results.extend(_decoded_views(decoded, depth + 1))
    if len(_PCT.findall(text)) >= MIN_PERCENT_ESCAPES:
        decoded = unquote(text)
        if decoded != text and _texty(decoded):
            results.append(
                (
                    View(name="url", text=fold(decoded)),
                    _finding(
                        "obfuscation",
                        "obfuscation",
                        0.25,
                        "finding.s0.url",
                        fragment=decoded[:200],
                        view="url",
                    ),
                )
            )
    return results


def normalize(text: str) -> NormalizedInput:
    folded: list[str] = []
    index_map: list[int] = []
    zero_width: list[int] = []
    bidi: list[int] = []
    tags: list[str] = []
    for i, ch in enumerate(text):
        code = ord(ch)
        if _TAG_FIRST <= code <= _TAG_LAST:
            if 0xE0020 <= code <= 0xE007E:
                tags.append(chr(code - 0xE0000))
            continue
        if ch in _BIDI:
            bidi.append(i)
            continue
        if _is_invisible(ch):
            zero_width.append(i)
            continue
        for out in fold_char(ch):
            folded.append(out)
            index_map.append(i)

    primary = View(name="text", text="".join(folded), index_map=tuple(index_map))
    views: list[View] = [primary]
    findings: list[Finding] = []

    if zero_width:
        findings.append(
            _finding(
                "obfuscation",
                "obfuscation",
                0.35,
                "finding.s0.invisible",
                span=Span(start=zero_width[0], end=zero_width[-1] + 1),
            )
        )
    if bidi:
        findings.append(
            _finding(
                "obfuscation",
                "obfuscation",
                0.5,
                "finding.s0.bidi",
                span=Span(start=bidi[0], end=bidi[-1] + 1),
            )
        )
    if tags:
        hidden = "".join(tags)
        views.append(View(name="tags", text=fold(hidden)))
        findings.append(
            _finding(
                "obfuscation",
                "obfuscation",
                0.7,
                "finding.s0.tags",
                fragment=hidden[:200],
                view="tags",
            )
        )

    skeleton, mixed = _skeleton(primary.text)
    if mixed:
        views.append(View(name="skeleton", text=skeleton, index_map=primary.index_map))
        start, end = mixed[0]
        findings.append(
            _finding(
                "obfuscation",
                "obfuscation",
                0.35,
                "finding.s0.mixed_script",
                span=primary.original_span(start, end),
                fragment=_orig(primary, text, start, end),
            )
        )

    # Decoders run on the original text so the spans they report are original offsets.
    for view, finding in _decoded_views(text):
        views.append(view)
        findings.append(finding)

    return NormalizedInput(original=text, views=tuple(views), findings=tuple(findings))


def _orig(view: View, original: str, start: int, end: int) -> str | None:
    span = view.original_span(start, end)
    return original[span.start : span.end] if span else None


def _skeleton(folded: str) -> tuple[str, list[tuple[int, int]]]:
    """Map look-alike letters to Latin inside words that mix Latin with Cyrillic/Greek."""
    chars = list(folded)
    mixed: list[tuple[int, int]] = []
    for m in _WORD.finditer(folded):
        word = m.group(0)
        has_latin = any("a" <= c <= "z" for c in word)
        has_other = any(c.translate(_CONFUSABLES) != c for c in word)
        if has_latin and has_other:
            mixed.append((m.start(), m.end()))
            for k in range(m.start(), m.end()):
                chars[k] = chars[k].translate(_CONFUSABLES)
    return "".join(chars), mixed
