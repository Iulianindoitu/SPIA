"""Stop hook of Claude Code (.claude/settings.json): a turn does not end with failing tests.

Runs pytest and vitest, at the same time, but only when the code changed since they last passed;
an answer without changes costs nothing. After MAX_BLOCKS refusals in a row it lets the turn end
and tells the user, so a test that cannot be fixed never keeps the agent in a loop.

By hand:  uv run python scripts/stop_check.py
"""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CODE = ("app", "core", "sdk", "policies", "datasets", "tests", "pyproject.toml", "uv.lock")
TIMING = "tests/api/test_nonfunctional.py"
MAX_BLOCKS = 3
TIMEOUT_S = 280  # under the timeout of the hook


def git(*args: str) -> str:
    cmd = [shutil.which("git") or "git", *args]
    done = subprocess.run(cmd, cwd=ROOT, capture_output=True, check=True)  # noqa: S603 - fixed
    return done.stdout.decode("utf-8")


def fingerprint() -> str:
    """The content of the code, committed or not."""
    digest = hashlib.sha256()
    listed = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", *CODE)
    for name in sorted(set(filter(None, listed.split("\0")))):
        path = ROOT / name
        digest.update(name.encode() + b"\0")
        digest.update(path.read_bytes() if path.is_file() else b"deleted")
    return digest.hexdigest()


def run_together(suites: dict[str, tuple[list[str], Path]], deadline: float) -> list[str]:
    """Runs the suites side by side; the end of the output of each one that failed."""
    running = {
        name: subprocess.Popen(  # noqa: S603 - the fixed commands of run_tests
            cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT
        )
        for name, (cmd, cwd) in suites.items()
    }
    failed = []
    for name, process in running.items():
        try:
            output, _ = process.communicate(timeout=max(1.0, deadline - time.monotonic()))
        except subprocess.TimeoutExpired:
            process.kill()
            output, _ = process.communicate()
            output += b"\n(stopped: too slow)"
        if process.returncode:
            tail = output.decode("utf-8", "replace").strip()[-2500:]
            failed.append(f"== {name} (exit {process.returncode})\n{tail}")
    return failed


def run_tests() -> list[str]:
    deadline = time.monotonic() + TIMEOUT_S
    pytest = [sys.executable, "-m", "pytest", "--tb=short", "-q", "-p", "no:cacheprovider"]
    vitest = [shutil.which("node") or "node", "node_modules/vitest/vitest.mjs", "run"]
    failed = run_together(
        {
            "pytest": ([*pytest, "--ignore=tests/api"], ROOT),
            "pytest api": ([*pytest, "tests/api", f"--ignore={TIMING}"], ROOT),
            # a few workers: the computer stays usable
            "vitest": ([*vitest, "--maxWorkers=4"], ROOT / "app" / "frontend"),
        },
        deadline,
    )
    # Alone: next to the others, the load would make the measured latency fail.
    return failed + run_together({"pytest timing": ([*pytest, TIMING], ROOT)}, deadline)


def main() -> int:
    state_file = Path(git("rev-parse", "--absolute-git-dir").strip()) / "spia-stop-check.json"
    try:
        state = json.loads(state_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        state = {}
    now = fingerprint()
    if state.get("passed") == now:
        return 0
    failed = run_tests()
    blocks = int(state.get("blocks", 0)) + 1 if failed else 0
    if not failed:
        state = {"passed": now}
    elif blocks <= MAX_BLOCKS:
        reason = "Tests fail. Repair the code, not the tests.\n" + "\n".join(failed)
        print(json.dumps({"decision": "block", "reason": reason}))
        state["blocks"] = blocks
    else:
        print(json.dumps({"systemMessage": "SPIA: the turn ended with FAILING tests."}))
        state["blocks"] = 0
    state_file.write_text(json.dumps(state), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
