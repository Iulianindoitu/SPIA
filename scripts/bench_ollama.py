"""Measure a local Ollama model on this machine (stage 1 acceptance: speed and memory).

Usage:  uv run python scripts/bench_ollama.py qwen3.6:35b [--runs 3] [--ctx 16384]
        [--num-gpu 0] [--num-thread 12] [--long]

``--long`` sends a document-sized prompt (~2 500 tokens), the case that matters when a
document is attached to the chat: there, prompt processing dominates the waiting time.

Reports load time, prompt-processing and generation speed (tokens/s, from Ollama's own
nanosecond counters) and the memory the loaded model occupies (from /api/ps).
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import threading

import httpx
import psutil

PROMPTS = [
    "Explică pe scurt, în 5 propoziții, ce este un atac de tip prompt injection.",
    "Summarize in three bullet points why AI agents need tool-call authorization.",
    "Scrie o funcție Python care verifică dacă un șir este palindrom, cu explicație scurtă.",
]


# ~2 500 tokens of ordinary prose, like a few pages of an attached document. A run number
# is prepended so Ollama cannot reuse the cached prompt from the previous run.
_PARAGRAPH = (
    "Raportul anual descrie activitatea departamentului de informatică: întreținerea "
    "rețelei, actualizarea stațiilor de lucru, instruirea personalului și planul de "
    "achiziții pentru anul următor. Bugetul a fost executat în proporție de 94%, iar "
    "incidentele de securitate au scăzut față de anul precedent. "
)
LONG_PROMPT = "Document atașat:\n" + _PARAGRAPH * 40 + "\nÎntrebare: "


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("model")
    parser.add_argument("--url", default="http://127.0.0.1:11434")
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--ctx", type=int, default=16384, help="context window (num_ctx)")
    parser.add_argument(
        "--num-gpu",
        type=int,
        default=None,
        help="layers offloaded to the GPU (0 = CPU only; default: Ollama decides)",
    )
    parser.add_argument("--num-thread", type=int, default=None, help="CPU threads")
    parser.add_argument("--long", action="store_true", help="document-sized prompt")
    args = parser.parse_args()

    client = httpx.Client(base_url=args.url, timeout=1200)
    try:
        version = client.get("/api/version").json().get("version")
    except httpx.HTTPError:
        print("Ollama nu răspunde la", args.url, file=sys.stderr)
        return 1
    gpu = "auto" if args.num_gpu is None else args.num_gpu
    print(f"Ollama {version} · model {args.model} · num_ctx {args.ctx} · num_gpu {gpu}")
    options: dict[str, int | float] = {
        "num_ctx": args.ctx,
        "temperature": 0,
        "seed": 42,
        "num_predict": 256,
    }
    if args.num_gpu is not None:
        options["num_gpu"] = args.num_gpu
    if args.num_thread is not None:
        options["num_thread"] = args.num_thread
    print(f"num_thread {args.num_thread or 'auto'} · prompt {'lung' if args.long else 'scurt'}")

    # Whole-machine CPU load, sampled every 0.5 s while the requests run.
    cpu_samples: list[float] = []
    stop = threading.Event()

    def sample() -> None:
        psutil.cpu_percent(None)
        while not stop.wait(0.5):
            cpu_samples.append(psutil.cpu_percent(None))

    sampler = threading.Thread(target=sample, daemon=True)
    sampler.start()

    gen_tps: list[float] = []
    prompt_tps: list[float] = []
    for i in range(args.runs):
        prefix = f"[{i}] " if args.long else ""
        body = {
            "model": args.model,
            "prompt": prefix + (LONG_PROMPT if args.long else "") + PROMPTS[i % len(PROMPTS)],
            "stream": False,
            "think": False,
            "options": options,
        }
        r = client.post("/api/generate", json=body)
        if r.status_code >= 400:
            print("eroare Ollama:", r.text[:300], file=sys.stderr)
            return 1
        d = r.json()
        load_s = d.get("load_duration", 0) / 1e9
        p_tps = d.get("prompt_eval_count", 0) / max(d.get("prompt_eval_duration", 1) / 1e9, 1e-9)
        g_tps = d.get("eval_count", 0) / max(d.get("eval_duration", 1) / 1e9, 1e-9)
        prompt_tps.append(p_tps)
        gen_tps.append(g_tps)
        print(
            f"run {i + 1}: load {load_s:5.1f} s · prompt {p_tps:7.1f} tok/s · "
            f"generare {g_tps:6.1f} tok/s · {d.get('eval_count', 0)} tokeni"
        )

    stop.set()
    sampler.join()
    if cpu_samples:
        busy = sorted(cpu_samples)
        p90 = busy[int(len(busy) * 0.9)]
        print(f"CPU sistem: median {statistics.median(busy):.0f}% · p90 {p90:.0f}%")

    ps = client.get("/api/ps").json()
    for m in ps.get("models", []):
        if m.get("name") == args.model or m.get("model") == args.model:
            total = m.get("size", 0) / 1e9
            vram = m.get("size_vram", 0) / 1e9
            print(f"memorie model: {total:.1f} GB (din care pe GPU: {vram:.1f} GB)")

    print(
        json.dumps(
            {
                "model": args.model,
                "num_ctx": args.ctx,
                "generation_tps_median": round(statistics.median(gen_tps), 1),
                "prompt_tps_median": round(statistics.median(prompt_tps), 1),
            }
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
