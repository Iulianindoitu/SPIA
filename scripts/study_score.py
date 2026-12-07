"""Score the two user studies of the SRS from CSV files filled in during the sessions.

  sus          RNF17: System Usability Scale, >= 5 participants, target mean >= 75
               CSV columns: participant,role,q1,...,q10   (answers 1-5)
  integration  RNF18: time from installation to the first intercepted call, target < 30 min
               CSV columns: participant,start,first_call   (HH:MM or HH:MM:SS, same day)

Usage:  uv run python scripts/study_score.py sus docs/studies/sus-results.csv
        uv run python scripts/study_score.py integration docs/studies/integration-results.csv
Protocols: docs/studies/SUS.md and docs/studies/INTEGRARE.md.
"""

from __future__ import annotations

import argparse
import csv
import math
import statistics
import sys
from datetime import datetime
from pathlib import Path

SUS_TARGET, MIN_PARTICIPANTS, MINUTES_TARGET = 75.0, 5, 30.0
MIN_SESSIONS = 3  # integration sessions (docs/studies/INTEGRARE.md); the SRS sets no number
# Two-sided 95 % Student t quantiles for small samples (df = n - 1).
T95 = {1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306,
       9: 2.262, 10: 2.228, 11: 2.201, 12: 2.179, 13: 2.160, 14: 2.145, 15: 2.131,
       19: 2.093, 24: 2.064, 29: 2.045}  # fmt: skip


def t95(df: int) -> float:
    known = [k for k in T95 if k <= df]
    return T95[max(known)] if known else T95[1]


def sus_score(answers: list[int]) -> float:
    """Brooke (1996): odd items score - 1, even items 5 - score, sum x 2.5 (0-100)."""
    if len(answers) != 10 or any(a not in (1, 2, 3, 4, 5) for a in answers):
        raise ValueError("SUS needs 10 answers between 1 and 5")
    total = sum(a - 1 if i % 2 == 0 else 5 - a for i, a in enumerate(answers))
    return total * 2.5


def summary(values: list[float]) -> tuple[float, float, float, float]:
    mean = statistics.mean(values)
    if len(values) < 2:
        return mean, 0.0, mean, mean
    sd = statistics.stdev(values)
    half = t95(len(values) - 1) * sd / math.sqrt(len(values))
    return mean, sd, mean - half, mean + half


def minutes(start: str, end: str) -> float:
    fmt = "%H:%M:%S" if start.count(":") == 2 else "%H:%M"
    a = datetime.strptime(start.strip(), fmt)
    b = datetime.strptime(end.strip(), "%H:%M:%S" if end.count(":") == 2 else "%H:%M")
    return (b - a).total_seconds() / 60


def run_sus(path: Path) -> int:
    rows = list(csv.DictReader(path.open(encoding="utf-8-sig")))
    scores = []
    for r in rows:
        s = sus_score([int(r[f"q{i}"]) for i in range(1, 11)])
        scores.append(s)
        print(f"{r['participant']:<12} {r.get('role', ''):<20} SUS {s:5.1f}")
    mean, sd, lo, hi = summary(scores)
    ok = len(scores) >= MIN_PARTICIPANTS and mean >= SUS_TARGET
    print(
        f"\nparticipanți {len(scores)} · medie {mean:.1f} · abatere {sd:.1f}"
        f" · IC 95% [{lo:.1f}, {hi:.1f}]"
    )
    print(
        f"RNF17 (≥ {MIN_PARTICIPANTS} participanți, medie ≥ {SUS_TARGET:.0f}): "
        + ("ÎNDEPLINITĂ" if ok else "NEÎNDEPLINITĂ")
    )
    return 0 if ok else 1


def run_integration(path: Path) -> int:
    rows = list(csv.DictReader(path.open(encoding="utf-8-sig")))
    times = []
    for r in rows:
        m = minutes(r["start"], r["first_call"])
        times.append(m)
        flag = "" if m < MINUTES_TARGET else "  (peste țintă)"
        print(f"{r['participant']:<12} {m:5.1f} min{flag}")
    mean, _sd, lo, hi = summary(times)
    ok = len(times) >= MIN_SESSIONS and max(times) < MINUTES_TARGET
    print(
        f"\nparticipanți {len(times)} · medie {mean:.1f} min · maxim {max(times):.1f} min"
        f" · IC 95% al mediei [{lo:.1f}, {hi:.1f}]"
    )
    print(
        f"RNF18 (≥ {MIN_SESSIONS} sesiuni, fiecare < {MINUTES_TARGET:.0f} min): "
        + ("ÎNDEPLINITĂ" if ok else "NEÎNDEPLINITĂ")
    )
    return 0 if ok else 1


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("study", choices=["sus", "integration"])
    ap.add_argument("csv", type=Path)
    args = ap.parse_args()
    return run_sus(args.csv) if args.study == "sus" else run_integration(args.csv)


if __name__ == "__main__":
    sys.exit(main())
