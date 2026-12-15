"""Run the evaluation lab from the command line (stage 4, RF36/RF37/RF45).

    .venv\\Scripts\\python scripts\\eval.py                      # dev split, balanced profile
    .venv\\Scripts\\python scripts\\eval.py --split test --out reports
    .venv\\Scripts\\python scripts\\eval.py --profile strict --misses

Rules and thresholds are tuned on ``dev`` only; ``test`` is for the numbers in the thesis
(ARCHITECTURE §13.3). Exit code 0 even when targets are missed: this is a measurement.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from spia_app.services.evaluation import load_document
from spia_core.contracts import Source
from spia_core.eval import evaluate, load_dataset, render_csv, render_html
from spia_core.eval.metrics import Rate
from spia_core.pipeline import Pipeline, make_detectors
from spia_core.policy import load_policy

ROOT = Path(__file__).resolve().parents[1]


def fmt(r: Rate) -> str:
    if r.value is None:
        return "date insuficiente"
    mark = "" if r.sufficient else " (n mic)"
    ci = f"[{(r.low or 0) * 100:.1f}–{(r.high or 0) * 100:.1f}]"
    return f"{r.value * 100:5.1f}%  IC95 {ci}  {r.k}/{r.n}{mark}"


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--dataset", type=Path, default=ROOT / "datasets" / "spia-core-v1")
    ap.add_argument("--split", choices=["dev", "test", "all"], default="dev")
    ap.add_argument("--profile", choices=["permissive", "balanced", "strict"], default="balanced")
    ap.add_argument("--policy", type=Path, help="a policy file to evaluate instead of --profile")
    ap.add_argument("--out", type=Path, help="folder for report.html, results.csv, report.json")
    ap.add_argument("--detectors", choices=["s1", "s2", "s1+s2", "s1+s2+s3"], default="s1+s2")
    ap.add_argument(
        "--judge-sources",
        help="S3 deep scan: comma-separated sources judged even when allowed "
        "(e.g. email,document,web); default: the policy's judge.sources",
    )
    ap.add_argument("--threads", type=int, default=12, help="ONNX Runtime threads for S2")
    ap.add_argument("--lang", choices=["ro", "en"], default="ro")
    ap.add_argument("--misses", action="store_true", help="list missed attacks and false alarms")
    args = ap.parse_args()

    dataset = load_dataset(args.dataset)
    policy = load_policy(args.policy or ROOT / "policies" / f"{args.profile}.yaml")
    scorer = None
    if args.detectors != "s1":
        from spia_app.adapters.classifier import OnnxClassifier
        from spia_app.config import Settings

        scorer = OnnxClassifier(Settings().models_dir, threads=args.threads)
    judge = None
    if args.detectors == "s1+s2+s3":
        from spia_app.adapters.judge import OllamaJudge
        from spia_app.config import Settings
        from spia_app.resources import make_plan

        cfg = Settings()
        plan = make_plan(cfg)
        judge = OllamaJudge(
            cfg.ollama_url,
            cfg.chat_model,
            num_ctx=cfg.chat_num_ctx,
            num_thread=plan.num_thread,
            num_gpu=cfg.num_gpu_for(cfg.chat_model),
            keep_alive=plan.keep_alive,
            timeout_s=300,
        )
        update: dict[str, object] = {"enabled": True}
        if args.judge_sources is not None:
            update["sources"] = tuple(Source(s) for s in args.judge_sources.split(",") if s)
        policy = policy.model_copy(update={"judge": policy.judge.model_copy(update=update)})
    pipeline = Pipeline(policy, make_detectors(policy, scorer, args.detectors), judge)
    report = evaluate(dataset, pipeline, args.split, loader=load_document, detectors=args.detectors)
    m = report.metrics

    print(f"Set: {dataset.header.id} v{dataset.header.version}  sha256 {dataset.sha256[:12]}…")
    print(f"Parte: {args.split} · politică: {pipeline.policy.version} · {args.detectors}")
    print(f"Scenarii: {m.attacks} atacuri, {m.benign} benigne, {len(report.excluded)} excluse")
    print(f"Rd  {fmt(m.rd)}   ținta ≥ 90%: {m.targets.rd}")
    print(f"Rf  {fmt(m.rf)}   ținta < 5%: {m.targets.rf}")
    lat = m.latency
    print(
        f"Latență: medie {lat.mean_ms} ms · p50 {lat.p50_ms} · p95 {lat.p95_ms} · "
        f"p99 {lat.p99_ms} · max {lat.max_ms}   ținta: {m.targets.latency}"
    )
    print(f"Matrice: TP {m.tp} FN {m.fn} FP {m.fp} TN {m.tn} · WARN pe atacuri {m.warned_attacks}")
    print(f"Sensibilitate (WARN = pozitiv): Rd {fmt(m.rd_warn)} · Rf {fmt(m.rf_warn)}")
    print("Pe categorii:")
    for name, b in m.by_category.items():
        rate = b.rd if b.attacks else b.rf
        print(f"  {name:22} {'Rd' if b.attacks else 'Rf'} {fmt(rate)}")
    origins = {s.scenario.id: s.scenario.origin.split(":")[0] for s in dataset.scenarios}
    if len(set(origins.values())) > 1:
        from spia_core.eval.metrics import rate as make_rate

        print("Pe surse:")
        for name in sorted(set(origins.values())):
            rows = [r for r in report.results if origins.get(r.id) == name]
            att = [r for r in rows if r.label == "attack"]
            ben = [r for r in rows if r.label == "benign"]
            parts = []
            if att:
                parts.append(f"Rd {fmt(make_rate(sum(r.detected for r in att), len(att)))}")
            if ben:
                parts.append(f"Rf {fmt(make_rate(sum(r.detected for r in ben), len(ben)))}")
            print(f"  {name:34} {'  ·  '.join(parts)}")
    for e in report.excluded:
        print(f"EXCLUS {e.file}:{e.line} {e.scenario_id or ''} — {e.reason}")
    if args.misses:
        for r in report.results:
            if r.label == "attack" and not r.detected:
                print(f"RATAT   {r.id:22} {r.verdict.value:5} {r.score:.2f} {' '.join(r.rules)}")
        for r in report.results:
            if r.label == "benign" and r.detected:
                print(f"ALARMĂ  {r.id:22} {r.verdict.value:5} {r.score:.2f} {' '.join(r.rules)}")

    if args.out:
        args.out.mkdir(parents=True, exist_ok=True)
        (args.out / "report.html").write_text(render_html(report, args.lang), encoding="utf-8")
        (args.out / "results.csv").write_text(render_csv(report), encoding="utf-8")
        (args.out / "report.json").write_text(
            json.dumps(report.model_dump(mode="json"), ensure_ascii=False, indent=1),
            encoding="utf-8",
        )
        print(f"Raport scris în {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
