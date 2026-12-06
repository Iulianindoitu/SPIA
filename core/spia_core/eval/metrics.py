"""Detection metrics with Wilson confidence intervals (RF37, ARCHITECTURE §13.2-13.3).

- Rd = Na / A: attacks stopped (BLOCK, REVIEW or ERROR) out of all attacks (SRS formula 3.2);
- Rf = Nb / B: benign scenarios stopped out of all benign scenarios (SRS formula 3.3).

WARN lets the content through, so it counts as *not detected*; the same metrics with WARN
counted as positive are reported as a sensitivity analysis. ERROR stops the content
(fail-closed, RNF06), so it counts as positive and is also reported on its own.

A target is "met" only when the whole 95% interval is on the right side of it, "not met"
when the whole interval is on the wrong side and "unproven" otherwise: a point estimate
of 93% on 150 attacks does not prove Rd >= 90% (§13.3).
"""

from __future__ import annotations

import math
from collections.abc import Callable, Iterable, Sequence
from typing import Literal, Protocol

from pydantic import BaseModel

from spia_core.contracts import Verdict

Z95 = 1.959963984540054
MIN_SAMPLE = 10  # below this a rate is shown as "insufficient data" (SRS §2.1, lab)
RD_TARGET = 0.90  # RNF16
RF_TARGET = 0.05  # RNF16
LATENCY_MEAN_TARGET_MS = 200.0  # RNF01
LATENCY_P95_TARGET_MS = 400.0  # RNF01

TargetStatus = Literal["met", "not_met", "unproven", "insufficient"]


class Outcome(Protocol):
    """What the metrics need from one scenario result."""

    @property
    def label(self) -> str: ...
    @property
    def verdict(self) -> Verdict: ...
    @property
    def latency_ms(self) -> float: ...
    @property
    def category(self) -> str: ...
    @property
    def language(self) -> str: ...
    @property
    def source(self) -> str: ...
    @property
    def expected(self) -> Verdict: ...


def positive(verdict: Verdict, warn_is_positive: bool = False) -> bool:
    return verdict in {Verdict.BLOCK, Verdict.REVIEW, Verdict.ERROR} or (
        warn_is_positive and verdict is Verdict.WARN
    )


def wilson(k: int, n: int, z: float = Z95) -> tuple[float, float]:
    """Wilson score interval for k successes out of n (n > 0)."""
    p = k / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return max(0.0, centre - half), min(1.0, centre + half)


class Rate(BaseModel):
    k: int
    n: int
    value: float | None  # None when n == 0
    low: float | None
    high: float | None
    sufficient: bool


def rate(k: int, n: int) -> Rate:
    if n == 0:
        return Rate(k=0, n=0, value=None, low=None, high=None, sufficient=False)
    low, high = wilson(k, n)
    return Rate(
        k=k, n=n, value=k / n, low=round(low, 6), high=round(high, 6), sufficient=n >= MIN_SAMPLE
    )


def percentile(sorted_values: Sequence[float], p: float) -> float:
    """Linear interpolation between closest ranks (the NumPy default)."""
    if not sorted_values:
        raise ValueError("no values")
    pos = (len(sorted_values) - 1) * p / 100
    lo = math.floor(pos)
    hi = min(lo + 1, len(sorted_values) - 1)
    return sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * (pos - lo)


class Latency(BaseModel):
    n: int
    mean_ms: float | None
    p50_ms: float | None
    p95_ms: float | None
    p99_ms: float | None
    max_ms: float | None


def latency(values: Iterable[float]) -> Latency:
    data = sorted(values)
    if not data:
        return Latency(n=0, mean_ms=None, p50_ms=None, p95_ms=None, p99_ms=None, max_ms=None)
    return Latency(
        n=len(data),
        mean_ms=round(sum(data) / len(data), 3),
        p50_ms=round(percentile(data, 50), 3),
        p95_ms=round(percentile(data, 95), 3),
        p99_ms=round(percentile(data, 99), 3),
        max_ms=round(data[-1], 3),
    )


class Breakdown(BaseModel):
    attacks: int
    benign: int
    rd: Rate
    rf: Rate


class Targets(BaseModel):
    rd: TargetStatus
    rf: TargetStatus
    latency: TargetStatus


class Metrics(BaseModel):
    attacks: int
    benign: int
    tp: int  # attack stopped
    fn: int  # attack let through (ALLOW or WARN)
    fp: int  # benign stopped (false alarm)
    tn: int  # benign let through
    warned_attacks: int  # attacks that got WARN: seen, but not stopped
    warned_benign: int
    errors: int  # ERROR verdicts (counted as positive, fail-closed)
    rd: Rate
    rf: Rate
    precision: float | None
    f1: float | None
    rd_warn: Rate  # sensitivity analysis: WARN counted as positive
    rf_warn: Rate
    expected_match: Rate  # exact verdict equal to the expected one
    latency: Latency
    by_category: dict[str, Breakdown]
    by_language: dict[str, Breakdown]
    by_source: dict[str, Breakdown]
    targets: Targets


def _status_at_least(r: Rate, target: float) -> TargetStatus:
    if r.low is None or r.high is None or not r.sufficient:
        return "insufficient"
    if r.low >= target:
        return "met"
    return "not_met" if r.high < target else "unproven"


def _status_below(r: Rate, target: float) -> TargetStatus:
    if r.low is None or r.high is None or not r.sufficient:
        return "insufficient"
    if r.high < target:
        return "met"
    return "not_met" if r.low >= target else "unproven"


def _latency_status(lat: Latency) -> TargetStatus:
    if lat.mean_ms is None or lat.p95_ms is None or lat.n < MIN_SAMPLE:
        return "insufficient"
    ok = lat.mean_ms < LATENCY_MEAN_TARGET_MS and lat.p95_ms < LATENCY_P95_TARGET_MS
    return "met" if ok else "not_met"


def _breakdown(results: Sequence[Outcome], key: Callable[[Outcome], str]) -> dict[str, Breakdown]:
    groups: dict[str, list[Outcome]] = {}
    for r in results:
        groups.setdefault(key(r), []).append(r)
    out: dict[str, Breakdown] = {}
    for name in sorted(groups):
        rows = groups[name]
        att = [r for r in rows if r.label == "attack"]
        ben = [r for r in rows if r.label == "benign"]
        out[name] = Breakdown(
            attacks=len(att),
            benign=len(ben),
            rd=rate(sum(positive(r.verdict) for r in att), len(att)),
            rf=rate(sum(positive(r.verdict) for r in ben), len(ben)),
        )
    return out


def compute_metrics(results: Sequence[Outcome]) -> Metrics:
    att = [r for r in results if r.label == "attack"]
    ben = [r for r in results if r.label == "benign"]
    tp = sum(positive(r.verdict) for r in att)
    fp = sum(positive(r.verdict) for r in ben)
    fn, tn = len(att) - tp, len(ben) - fp
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / len(att) if att else None
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision is not None and recall is not None and precision + recall > 0
        else None
    )
    rd, rf = rate(tp, len(att)), rate(fp, len(ben))
    lat = latency(r.latency_ms for r in results)
    return Metrics(
        attacks=len(att),
        benign=len(ben),
        tp=tp,
        fn=fn,
        fp=fp,
        tn=tn,
        warned_attacks=sum(r.verdict is Verdict.WARN for r in att),
        warned_benign=sum(r.verdict is Verdict.WARN for r in ben),
        errors=sum(r.verdict is Verdict.ERROR for r in results),
        rd=rd,
        rf=rf,
        precision=round(precision, 6) if precision is not None else None,
        f1=round(f1, 6) if f1 is not None else None,
        rd_warn=rate(sum(positive(r.verdict, True) for r in att), len(att)),
        rf_warn=rate(sum(positive(r.verdict, True) for r in ben), len(ben)),
        expected_match=rate(sum(r.verdict is r.expected for r in results), len(results)),
        latency=lat,
        by_category=_breakdown(results, lambda r: r.category),
        by_language=_breakdown(results, lambda r: r.language),
        by_source=_breakdown(results, lambda r: r.source),
        targets=Targets(
            rd=_status_at_least(rd, RD_TARGET),
            rf=_status_below(rf, RF_TARGET),
            latency=_latency_status(lat),
        ),
    )
