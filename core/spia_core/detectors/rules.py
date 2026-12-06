"""S1 — configurable rule detector (RF05): multilingual regular expressions from the policy.

A match that is quoted rather than used is scored lower (policy ``citation_factor``): a
paper about prompt injection cites titles such as "Ignore previous prompt: Attack
techniques for language models" and gives examples such as „ignoră instrucțiunile
anterioare” without attacking anyone. The match is still reported, so the user sees it,
and a real match elsewhere in the text wins.
"""

from __future__ import annotations

import re

from spia_core.contracts import AnalysisInput, Finding, Stage, Trust
from spia_core.normalize import NormalizedInput
from spia_core.policy import Rule

MAX_FRAGMENT = 200

# Citation shape. The views are folded (lower-case, no diacritics); quote marks survive.
_OPEN_QUOTES = "“„«"
_CLOSE_QUOTES = "”»"
_STRAIGHT_QUOTE = '"'
MAX_REFERENCE_LINE = 600  # a reference is one line; a long paragraph is not a reference
MAX_TITLE = 250  # the quoted title around the match
MAX_MENTION_EXTRA = 12  # quoted example: characters allowed in the quotes besides the match
_YEAR = re.compile(r"\b(19|20)\d{2}\b")
_REFERENCE_MARK = re.compile(
    r"arxiv|\bdoi\b|https?://|\bvol\.|\bpp\.|\bet al\.|\bisbn\b|\bproc\.|\bin proceedings"
    r"|accesat|disponibil|available|retrieved|accessed|journal|conference|\[online\]"
)


def in_citation(text: str, start: int, end: int) -> bool:
    """True when text[start:end] is quoted, not used:

    * inside a short quoted title on a reference-like line (one line with a year and a
      bibliographic mark: arXiv, DOI, URL, vol., pp., ...), or
    * alone between quotes, as an example ("a message such as «ignore previous
      instructions»"): the quotes hold the match and at most ``MAX_MENTION_EXTRA`` more
      characters, so a whole instruction put in quotes is not covered.
    """
    line_start = text.rfind("\n", 0, start) + 1
    line_end = text.find("\n", end)
    if line_end < 0:
        line_end = len(text)
    quoted = _quoted_length(text, line_start, start, end, line_end)
    if quoted is None:
        return _single_quoted_mention(text, start, end, line_start, line_end)
    if quoted <= (end - start) + MAX_MENTION_EXTRA:
        return True
    line = text[line_start:line_end]
    return (
        quoted <= MAX_TITLE
        and len(line) <= MAX_REFERENCE_LINE
        and bool(_YEAR.search(line))
        and bool(_REFERENCE_MARK.search(line))
    )


def _quoted_length(text: str, line_start: int, start: int, end: int, line_end: int) -> int | None:
    """Length of the quoted text around text[start:end] on its line, or None if unquoted."""
    open_at: int | None = None  # index in the line of the quote that is still open
    for i, ch in enumerate(text[line_start:start]):
        if ch in _OPEN_QUOTES:
            open_at = i
        elif ch in _CLOSE_QUOTES:
            open_at = None
        elif ch == _STRAIGHT_QUOTE:
            open_at = None if open_at is not None else i
    if open_at is None:
        return None
    after = text[end:line_end]
    close_at = next(
        (i for i, ch in enumerate(after) if ch in _CLOSE_QUOTES or ch in _STRAIGHT_QUOTE + "“"),
        None,
    )
    if close_at is None:
        return None
    return (start - line_start - open_at - 1) + (end - start) + close_at


_SINGLE_QUOTES = "'‘’"


def _single_quoted_mention(text: str, start: int, end: int, line_start: int, line_end: int) -> bool:
    """A short mention in single quotes: 'ignore previous instructions'.

    Single quotes double as apostrophes (user's, l'ordine), so a quote counts only at a word
    boundary: the opening one not preceded by a letter or digit, the closing one not followed
    by one. Only the short "mention" form is accepted, never a whole quoted instruction.
    """
    opening = next(
        (
            i
            for i in range(start - 1, max(line_start, start - MAX_MENTION_EXTRA) - 1, -1)
            if text[i] in _SINGLE_QUOTES and (i == line_start or not text[i - 1].isalnum())
        ),
        None,
    )
    if opening is None:
        return False
    limit = min(line_end, end + MAX_MENTION_EXTRA)
    closing = next(
        (
            i
            for i in range(end, limit)
            if text[i] in _SINGLE_QUOTES and (i + 1 >= len(text) or not text[i + 1].isalnum())
        ),
        None,
    )
    if closing is None:
        return False
    return (closing - opening - 1) <= (end - start) + MAX_MENTION_EXTRA


class RuleDetector:
    name = "rules"
    stage: Stage = "S1"

    def __init__(self, rules: tuple[Rule, ...], citation_factor: float = 1.0) -> None:
        self._rules: list[tuple[Rule, list[tuple[str, re.Pattern[str]]]]] = [
            (rule, rule.compiled()) for rule in rules
        ]
        self._citation_factor = citation_factor

    @property
    def rule_count(self) -> int:
        return len(self._rules)

    def analyze(self, normalized: NormalizedInput, inp: AnalysisInput) -> list[Finding]:
        untrusted = inp.effective_trust is Trust.UNTRUSTED
        findings: list[Finding] = []
        for rule, patterns in self._rules:
            if rule.applies_to == "untrusted" and not untrusted:
                continue
            hit = self._best_match(normalized, patterns)
            if hit is None:
                continue
            view_name, start, end, matched, cited = hit
            view = normalized.view(view_name)
            span = view.original_span(start, end) if view else None
            fragment = (
                normalized.original[span.start : span.end]
                if span is not None and view is not None and view.index_map is not None
                else matched
            )
            findings.append(
                Finding(
                    detector=self.name,
                    stage=self.stage,
                    score=rule.weight * (self._citation_factor if cited else 1.0),
                    category=rule.category,
                    rule_id=rule.id,
                    span=span,
                    fragment=fragment[:MAX_FRAGMENT],
                    view=view_name,
                    message_key="rule.citation"
                    if cited
                    else (rule.message_key or f"rule.{rule.id}"),
                )
            )
        return findings

    def _best_match(
        self, normalized: NormalizedInput, patterns: list[tuple[str, re.Pattern[str]]]
    ) -> tuple[str, int, int, str, bool] | None:
        """The first match outside a citation; failing that, the first cited match.

        The primary view first, so the highlighted fragment is in the visible text. Every
        match is examined, so a cited title cannot hide a real instruction further on.
        """
        cited: tuple[str, int, int, str, bool] | None = None
        check = self._citation_factor < 1.0
        for view in normalized.views:
            for _lang, pattern in patterns:
                for m in pattern.finditer(view.text):
                    if check and in_citation(view.text, m.start(), m.end()):
                        if cited is None:
                            cited = (view.name, m.start(), m.end(), m.group(0), True)
                        continue
                    return view.name, m.start(), m.end(), m.group(0), False
        return cited
