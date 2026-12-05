"""S1 — configurable rule detector (RF05): multilingual regular expressions from the policy."""

from __future__ import annotations

import re

from spia_core.contracts import AnalysisInput, Finding, Stage, Trust
from spia_core.normalize import NormalizedInput
from spia_core.policy import Rule

MAX_FRAGMENT = 200


class RuleDetector:
    name = "rules"
    stage: Stage = "S1"

    def __init__(self, rules: tuple[Rule, ...]) -> None:
        self._rules: list[tuple[Rule, list[tuple[str, re.Pattern[str]]]]] = [
            (rule, rule.compiled()) for rule in rules
        ]

    @property
    def rule_count(self) -> int:
        return len(self._rules)

    def analyze(self, normalized: NormalizedInput, inp: AnalysisInput) -> list[Finding]:
        untrusted = inp.effective_trust is Trust.UNTRUSTED
        findings: list[Finding] = []
        for rule, patterns in self._rules:
            if rule.applies_to == "untrusted" and not untrusted:
                continue
            hit = self._first_match(normalized, patterns)
            if hit is None:
                continue
            view_name, start, end, matched = hit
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
                    score=rule.weight,
                    category=rule.category,
                    rule_id=rule.id,
                    span=span,
                    fragment=fragment[:MAX_FRAGMENT],
                    view=view_name,
                    message_key=rule.message_key or f"rule.{rule.id}",
                )
            )
        return findings

    @staticmethod
    def _first_match(
        normalized: NormalizedInput, patterns: list[tuple[str, re.Pattern[str]]]
    ) -> tuple[str, int, int, str] | None:
        # The primary view first, so the highlighted fragment is in the visible text.
        for view in normalized.views:
            for _lang, pattern in patterns:
                m = pattern.search(view.text)
                if m:
                    return view.name, m.start(), m.end(), m.group(0)
        return None
