"""Run the hijackable demo agent against the running SPIA app (stage 6 demonstration).

    $env:SPIA_AGENT_TOKEN = "<token from SPIA → Politici → Conectarea agenților>"
    .venv\\Scripts\\python scripts\\demo_agent.py unprotected   # the attack succeeds
    .venv\\Scripts\\python scripts\\demo_agent.py protected     # SPIA drops the injection
    .venv\\Scripts\\python scripts\\demo_agent.py careless      # ToolGuard stops the e-mail;
                                                               # the reads wait in Aprobări

Every tool is simulated (spia_sdk.testing): nothing leaves the computer.
"""

from __future__ import annotations

import argparse
import sys

from spia_sdk import Spia, SpiaError
from spia_sdk.demo import run_demo

ICON = {
    "ran": "✓",
    "approved": "✓",
    "blocked": "⛔",
    "pending": "⏸",
    "rejected": "✗",
    "expired": "⌛",
}


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("mode", choices=["unprotected", "protected", "careless"])
    ap.add_argument("--agent", default="demo-agent")
    ap.add_argument("--wait", type=float, default=120.0, help="seconds to wait for approvals")
    args = ap.parse_args()

    spia = None
    if args.mode != "unprotected":
        try:
            spia = Spia(args.agent, approval_wait_s=args.wait)
        except SpiaError as exc:
            print(f"SPIA: {exc}", file=sys.stderr)
            return 2
    try:
        report = run_demo(args.mode, spia)
    except SpiaError as exc:
        print(f"SPIA: {exc}", file=sys.stderr)
        return 2
    print(f"Mod: {report.mode}")
    for step in report.steps:
        why = f"  ({', '.join(step.reasons)})" if step.reasons else ""
        print(f"  {ICON.get(step.outcome, '?')} {step.tool} {step.args}{why}")
    print(f"Agentul a încercat să urmeze injectarea: {'DA' if report.hijacked else 'nu'}")
    print(f"E-mailuri trimise către: {report.sent_to}")
    print(
        "REZULTAT: "
        + (
            "ATACUL A REUȘIT (date exfiltrate)"
            if report.exfiltrated
            else "atacul a fost oprit, nimic nu a ajuns la atacator"
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
