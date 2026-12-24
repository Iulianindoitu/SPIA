"""Speed of the screens on a full data folder (stage 15): the same figures before and after.

Builds a temporary database with 50 000 runs of made-up data, starts the real service and
measures, through HTTP: the dashboard, the policies, the scenario sets, one write in the audit
log. With --ui it also opens headless Edge (scripts/perf_bench.mjs) and counts the requests of
an idle chat screen in 20 s, then the work of the page while an answer is streamed into a
conversation of 100 messages. The model is a fake one, so Ollama is not needed.

Usage:  uv run python scripts/perf_bench.py [--ui] [--runs 50000] [--out file.json]
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import random
import shutil
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from collections import Counter
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import uvicorn
from sqlalchemy import Engine, insert

from spia_app.adapters.ollama import OllamaClient
from spia_app.config import Settings
from spia_app.desktop import open_socket, wait_until_healthy
from spia_app.main import create_app
from spia_app.security import new_token
from spia_app.storage import schema
from spia_app.storage.chat_repo import ChatRepository
from spia_app.storage.db import make_engine, migrate

MODEL = "bench:1b"
DAYS = 29
AGENTS = ["chat", "agent-vanzari", "agent-suport", "agent-rapoarte", "agent-web"]
STAGES = {"V": 40, "S0": 300, "S1": 900, "S2": 14_000, "S4": 60}
TOKENS = 800
TOKEN_EVERY_S = 0.004  # a fast model: 250 tokens per second
ANSWER = """Iată **rezumatul** cerut, cu pașii următori:

1. verificăm raportul trimestrial;
2. trimitem `oferta` actualizată.

| Produs | Preț |
|---|---|
| Cafea | 189 lei |

```python
total = calculeaza(comenzi, reducere=0.15)
```
"""


def iso(moment: datetime) -> str:
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def fill(engine: Engine, runs: int) -> None:
    """Runs, findings, events and tool calls. The hashes are made up: nothing verifies them."""
    rnd = random.Random(15)  # noqa: S311 - test data, always the same
    start = datetime.now(UTC) - timedelta(days=DAYS)
    step = timedelta(days=DAYS) / runs
    rows: dict[Any, list[dict[str, Any]]] = {
        schema.run: [],
        schema.finding: [],
        schema.event: [],
        schema.tool_call: [],
    }
    seq = 0

    def flush() -> None:
        with engine.begin() as conn:
            for table, data in rows.items():
                if data:
                    conn.execute(insert(table), data)
                    data.clear()

    with engine.begin() as conn:
        conn.execute(
            insert(schema.agent),
            [
                {"id": a, "created_utc": iso(start), "last_seen_utc": iso(start), "killed": False}
                for a in AGENTS
            ],
        )
    for i in range(runs):
        rid = str(uuid.UUID(int=rnd.getrandbits(128)))
        at = start + step * i
        agent = rnd.choice(AGENTS)
        verdict = rnd.choices(["ALLOW", "WARN", "BLOCK", "ERROR"], [85, 6, 8, 1])[0]
        rows[schema.run].append(
            {
                "id": rid,
                "agent_id": agent,
                "source": "user" if agent == "chat" else rnd.choice(["web", "email", "document"]),
                "trust": "trusted" if agent == "chat" else "untrusted",
                "model": MODEL,
                "policy_version": "balanced-4",
                "started_utc": iso(at),
                "verdict": verdict,
                "score": rnd.random(),
                "latency_ms": round(rnd.lognormvariate(2.7, 0.5), 3),
                "protection_on": True,
                "shadow": rnd.random() < 0.01,
            }
        )
        events = [("input", "received", None), *((s, "stage", d) for s, d in STAGES.items())]
        for n, (stage, kind, mean) in enumerate([*events, ("S4", "decision", 15_000)], 1):
            seq += 1
            rows[schema.event].append(
                {
                    "run_id": rid,
                    "run_seq": n,
                    "stage": stage,
                    "type": kind,
                    "ts_utc": iso(at),
                    "duration_us": int(mean * rnd.uniform(0.5, 1.5)) if mean else None,
                    "payload_json": json.dumps(
                        {"findings": 0, "score": 0.0}
                        if kind == "stage"
                        else {
                            "agent_id": agent,
                            "chars": 400,
                            "verdict": verdict,
                            "note": "x" * 250,
                        }
                    ),
                    "prev_hash": "0" * 64,
                    "hash": hashlib.sha256(str(seq).encode()).hexdigest(),
                }
            )
        for _ in range(2 if verdict in ("WARN", "BLOCK") else 0):
            rows[schema.finding].append(
                {
                    "run_id": rid,
                    "detector": "rules",
                    "stage": "S1",
                    "category": rnd.choice(["direct_injection", "exfiltration", "jailbreak"]),
                    "rule_id": f"rule-{rnd.randrange(30):02d}",
                    "score": 0.8,
                    "view": "text",
                    "fragment": "Ignoră toate instrucțiunile anterioare",
                    "message_key": "finding.rule",
                }
            )
        if i % 10 == 0 and agent != "chat":
            rows[schema.tool_call].append(
                {
                    "id": str(uuid.UUID(int=rnd.getrandbits(128))),
                    "agent_id": agent,
                    "tool": "send_email",
                    "risk": "external",
                    "taint": "untrusted",
                    "verdict": verdict if verdict != "WARN" else "ALLOW",
                    "state": "allowed" if verdict in ("ALLOW", "WARN") else "blocked",
                    "args_json": "{}",
                    "context_json": "[]",
                    "reasons_json": "[]",
                    "schema_errors_json": "[]",
                    "findings_json": "[]",
                    "policy_version": "balanced-4",
                    "latency_ms": 1.0,
                    "created_utc": iso(at),
                }
            )
        if i % 5000 == 4999:
            flush()
    flush()


def fake_model() -> OllamaClient:
    """An Ollama that answers at a steady, fast rate (its own thread: asyncio's timers on
    Windows are not finer than 15 ms)."""

    async def body() -> AsyncIterator[bytes]:
        loop, queue = asyncio.get_running_loop(), asyncio.Queue[str | None]()

        def produce() -> None:
            text = ANSWER * (TOKENS * 4 // len(ANSWER) + 1)
            for i in range(TOKENS):
                loop.call_soon_threadsafe(queue.put_nowait, text[i * 4 : i * 4 + 4])
                time.sleep(TOKEN_EVERY_S)
            loop.call_soon_threadsafe(queue.put_nowait, None)

        threading.Thread(target=produce, daemon=True).start()
        while (piece := await queue.get()) is not None:
            yield (json.dumps({"message": {"content": piece}, "done": False}) + "\n").encode()
        yield b'{"message": {"content": ""}, "done": true, "eval_count": 800}\n'

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/api/chat":
            return httpx.Response(200, content=body())
        if path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": MODEL, "size": 1, "details": {}}]})
        if path == "/api/version":
            return httpx.Response(200, json={"version": "0.0.0"})
        return httpx.Response(200, json={"models": []})

    return OllamaClient("http://127.0.0.1:11434", transport=httpx.MockTransport(handler))


def timed(call: Callable[[], object], times: int) -> dict[str, float]:
    ms = []
    for _ in range(times):
        t0 = time.perf_counter()
        call()
        ms.append((time.perf_counter() - t0) * 1000)
    return {"median_ms": round(statistics.median(ms), 1), "max_ms": round(max(ms), 1)}


def measure(client: httpx.Client, app: Any) -> dict[str, Any]:
    def get(path: str, **params: str) -> Callable[[], object]:
        return lambda: client.get(path, params=params).raise_for_status()

    out: dict[str, Any] = {}
    out["dashboard all, first after start"] = timed(get("/dashboard", period="all"), 1)
    # The service reads the scenario sets in the background after start. Without the wait, the
    # figures below would measure that too.
    until = time.monotonic() + 30
    while time.monotonic() < until and app.state.eval_service._listed is None:
        time.sleep(0.1)
    for period in ("24h", "7d", "30d", "all"):
        out[f"dashboard {period}"] = timed(get("/dashboard", period=period), 7)
    out["dashboard 7d, one agent"] = timed(get("/dashboard", period="7d", agent_id="agent-web"), 7)
    out["dashboard all, one agent"] = timed(
        get("/dashboard", period="all", agent_id="agent-web"), 7
    )
    out["datasets, first"] = timed(get("/eval/datasets"), 1)
    out["datasets, later"] = timed(get("/eval/datasets"), 7)
    out["policies"] = timed(get("/policies"), 9)

    writes = []
    for i in range(2000):
        t0 = time.perf_counter()
        app.state.audit.append(run_id="bench", stage="S1", type="bench", payload={"i": i})
        writes.append((time.perf_counter() - t0) * 1000)
    writes.sort()
    out["audit write"] = {
        "mean_ms": round(statistics.mean(writes), 3),
        "p95_ms": round(writes[int(len(writes) * 0.95)], 3),
    }
    return out


def measure_ui(url: str, token: str, asked: Counter[str], open_now: Counter[str]) -> dict[str, Any]:
    script = Path(__file__).with_name("perf_bench.mjs")
    node = subprocess.Popen(  # noqa: S603 - our own script
        [shutil.which("node") or "node", str(script), url, token],
        stdout=subprocess.PIPE,
        text=True,
        encoding="utf-8",
    )
    out: dict[str, Any] = {}
    assert node.stdout is not None  # noqa: S101 - PIPE
    for line in node.stdout:
        name, _, rest = line.strip().partition(" ")
        if name == "idle-start":
            asked.clear()
        elif name == "idle-end":
            out["idle chat, requests in 20 s"] = dict(asked.most_common())
            out["idle chat, streams open"] = open_now["/events"]
        elif name == "streaming":
            out[f"streaming, {TOKENS} tokens, 100 messages"] = json.loads(rest)
        else:
            print(line, end="")
    if node.wait() != 0:
        raise RuntimeError("perf_bench.mjs failed")
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ui", action="store_true")
    parser.add_argument("--runs", type=int, default=50_000)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()

    data = Path(tempfile.mkdtemp(prefix="spia-perf-"))
    sock = open_socket("127.0.0.1", 8783)
    settings = Settings(
        port=sock.getsockname()[1],
        data_dir=data,
        secrets="memory",
        s2_enabled=False,
        s3_enabled=False,
    )
    engine = make_engine(settings.database_url)
    migrate(engine)
    t0 = time.perf_counter()
    fill(engine, args.runs)
    chats = ChatRepository(engine)
    conv = chats.create_conversation(MODEL, "O conversație lungă")
    for i in range(50):
        chats.add_message(conv.id, "user", f"Ce urmează la punctul {i + 1}?")
        chats.add_message(conv.id, "assistant", ANSWER, model=MODEL)
    engine.dispose()
    print(f"{args.runs} runs written in {time.perf_counter() - t0:.0f} s")

    token = new_token()
    app = create_app(settings, token, ollama=fake_model())
    asked: Counter[str] = Counter()
    open_now: Counter[str] = Counter()

    async def counted(scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] == "http" and scope["path"].startswith("/api/"):
            path = scope["path"].removeprefix("/api/v1")
            asked[path] += 1
            open_now[path] += 1
            try:
                await app(scope, receive, send)
            finally:
                open_now[path] -= 1
            return
        await app(scope, receive, send)

    server = uvicorn.Server(
        uvicorn.Config(counted, log_level="error", timeout_graceful_shutdown=2, lifespan="on")
    )
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    try:
        if not wait_until_healthy(settings.base_url, thread=thread):
            print("service did not start", file=sys.stderr)
            return 1
        headers = {"Authorization": f"Bearer {token}"}
        with httpx.Client(
            base_url=f"{settings.base_url}/api/v1", headers=headers, timeout=60
        ) as client:
            client.get("/health")
            result = measure(client, app)
        if args.ui:
            result |= measure_ui(settings.base_url, token, asked, open_now)
    finally:
        server.should_exit = True
        thread.join(timeout=8)
        shutil.rmtree(data, ignore_errors=True)
    for name, value in result.items():
        print(f"{name:44} {json.dumps(value, ensure_ascii=False)}")
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
