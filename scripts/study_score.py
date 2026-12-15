"""Score the two user studies of the SRS from CSV files filled in during the sessions.

  sus          RNF17: System Usability Scale, >= 5 participants, target mean >= 75
               CSV columns: participant,role,q1,...,q10   (answers 1-5)
  integration  RNF18: time from installation to the first intercepted call, target < 30 min
               CSV columns: participant,start,first_call   (HH:MM or HH:MM:SS, same day)

Usage:  uv run python scripts/study_score.py sus docs/studies/sus-results.csv
        uv run python scripts/study_score.py integration docs/studies/integration-results.csv
Protocols: docs/studies/SUS.md and docs/studies/INTEGRARE.md. The application's study screen
(Setări → Studii) writes the same files, in SPIA_STUDY_DIR (default Documents\\SPIA-studii).
"""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

from spia_app.services.study import (
    MIN_PARTICIPANTS,
    MIN_SESSIONS,
    MINUTES_TARGET,
    SUS_TARGET,
    minutes,
    summary,
    sus_score,
    t95,
)

__all__ = ["minutes", "summary", "sus_score", "t95"]

# The scoring is shared with the application's study screen (spia_app.services.study).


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
