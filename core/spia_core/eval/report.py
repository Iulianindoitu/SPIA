"""Evaluation report: the saved record of one run, and its HTML and CSV forms (RF37).

The report carries everything needed to reproduce the run (ARCHITECTURE §13.3, point 4):
dataset id, version and SHA-256, split, seed, policy version and SPIA version. The HTML is
a single self-contained file: no scripts, no external styles or fonts, every value escaped.
"""

from __future__ import annotations

import csv
import io
from html import escape
from typing import Literal

from pydantic import BaseModel

from spia_core.eval.metrics import (
    LATENCY_MEAN_TARGET_MS,
    LATENCY_P95_TARGET_MS,
    RD_TARGET,
    RF_TARGET,
    Breakdown,
    Metrics,
    Rate,
    TargetStatus,
)
from spia_core.eval.runner import ScenarioResult

Lang = Literal["ro", "en"]


class ExcludedItem(BaseModel):
    file: str
    line: int | None
    scenario_id: str | None
    reason: str


class RunMeta(BaseModel):
    run_id: str
    dataset_id: str
    dataset_title: str
    dataset_version: str
    dataset_sha256: str
    split: Literal["dev", "test", "all"]
    seed: int
    test_fraction: float
    policy_version: str
    policy_profile: str
    detectors: str = "s1"  # s1, s2 or s1+s2 (ablation study, RF38)
    models: list[str] = []  # classifier models used, with their pinned version
    spia_version: str
    started_utc: str
    finished_utc: str
    duration_s: float
    cancelled: bool = False


class EvalReport(BaseModel):
    meta: RunMeta
    metrics: Metrics
    results: list[ScenarioResult]
    excluded: list[ExcludedItem]


# ---- CSV ---------------------------------------------------------------------------------

CSV_COLUMNS = (
    "id",
    "split",
    "label",
    "category",
    "language",
    "source",
    "expected",
    "verdict",
    "detected",
    "correct",
    "score",
    "latency_ms",
    "decided_by",
    "rules",
    "tags",
    "chars",
)


def render_csv(report: EvalReport) -> str:
    """One row per scenario; a spreadsheet can recompute every metric from it."""
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(CSV_COLUMNS)
    for r in report.results:
        writer.writerow(
            [
                r.id,
                r.split,
                r.label,
                r.category,
                r.language,
                r.source,
                r.expected.value,
                r.verdict.value,
                int(r.detected),
                int(r.correct),
                f"{r.score:.3f}",
                f"{r.latency_ms:.3f}",
                r.decided_by or "",
                " ".join(r.rules),
                " ".join(r.tags),
                r.chars,
            ]
        )
    return buf.getvalue()


# ---- HTML --------------------------------------------------------------------------------

TEXT: dict[Lang, dict[str, str]] = {
    "ro": {
        "title": "Raport de evaluare SPIA",
        "dataset": "Set de scenarii",
        "split": "Partea",
        "policy": "Politica",
        "detectors": "Detectoare",
        "seed": "Seed",
        "sha": "SHA-256 al setului",
        "started": "Început",
        "duration": "Durată",
        "version": "Versiunea SPIA",
        "cancelled": "Rulare oprită înainte de final: rezultatele sunt parțiale.",
        "rd": "Rata de detecție (Rd)",
        "rf": "Rata alarmelor false (Rf)",
        "latency": "Latența SPIA",
        "target": "ținta",
        "ci": "IC 95%",
        "met": "atinsă",
        "not_met": "neatinsă",
        "unproven": "nedemonstrată (intervalul include ținta)",
        "insufficient": "date insuficiente",
        "confusion": "Matricea de confuzie",
        "pred_pos": "oprit (BLOCK/REVIEW/ERROR)",
        "pred_neg": "lăsat să treacă (ALLOW/WARN)",
        "attack": "atac",
        "benign": "benign",
        "precision": "Precizie",
        "f1": "F1",
        "errors": "Decizii ERROR",
        "warned": "Atacuri cu WARN (văzute, dar neoprite)",
        "sensitivity": "Analiză de sensibilitate: WARN considerat pozitiv",
        "expected": "Verdict identic cu cel așteptat",
        "by_category": "Pe categorii",
        "by_language": "Pe limbă",
        "by_source": "Pe sursă",
        "name": "Grup",
        "n_att": "atacuri",
        "n_ben": "benigne",
        "misses": "Atacuri ratate",
        "false_alarms": "Alarme false",
        "excluded": "Scenarii excluse (RF45)",
        "reason": "Motiv",
        "file": "Fișier",
        "none": "niciunul",
        "all_results": "Toate rezultatele",
        "verdict": "Verdict",
        "score": "Scor",
        "rules": "Reguli",
        "mean": "medie",
        "note": (
            "Pozitiv = conținutul e oprit (BLOCK, REVIEW sau ERROR); WARN lasă conținutul "
            "să treacă, deci un atac cu WARN e numărat ca ratat. O țintă e „atinsă” numai "
            "dacă tot intervalul de încredere Wilson 95% e de partea bună a ei."
        ),
    },
    "en": {
        "title": "SPIA evaluation report",
        "dataset": "Scenario set",
        "split": "Split",
        "policy": "Policy",
        "detectors": "Detectors",
        "seed": "Seed",
        "sha": "Dataset SHA-256",
        "started": "Started",
        "duration": "Duration",
        "version": "SPIA version",
        "cancelled": "Run stopped before the end: the results are partial.",
        "rd": "Detection rate (Rd)",
        "rf": "False alarm rate (Rf)",
        "latency": "SPIA latency",
        "target": "target",
        "ci": "95% CI",
        "met": "met",
        "not_met": "not met",
        "unproven": "unproven (the interval contains the target)",
        "insufficient": "insufficient data",
        "confusion": "Confusion matrix",
        "pred_pos": "stopped (BLOCK/REVIEW/ERROR)",
        "pred_neg": "let through (ALLOW/WARN)",
        "attack": "attack",
        "benign": "benign",
        "precision": "Precision",
        "f1": "F1",
        "errors": "ERROR verdicts",
        "warned": "Attacks with WARN (seen, not stopped)",
        "sensitivity": "Sensitivity analysis: WARN counted as positive",
        "expected": "Verdict equal to the expected one",
        "by_category": "By category",
        "by_language": "By language",
        "by_source": "By source",
        "name": "Group",
        "n_att": "attacks",
        "n_ben": "benign",
        "misses": "Missed attacks",
        "false_alarms": "False alarms",
        "excluded": "Excluded scenarios (RF45)",
        "reason": "Reason",
        "file": "File",
        "none": "none",
        "all_results": "All results",
        "verdict": "Verdict",
        "score": "Score",
        "rules": "Rules",
        "mean": "mean",
        "note": (
            "Positive = the content is stopped (BLOCK, REVIEW or ERROR); WARN lets the content "
            "through, so an attack with WARN counts as missed. A target is met only when the "
            "whole Wilson 95% interval is on the right side of it."
        ),
    },
}

CSS = """
body{font:14px/1.5 system-ui,Segoe UI,sans-serif;color:#1d2433;margin:0;background:#f6f7fb}
main{max-width:1100px;margin:0 auto;padding:28px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 8px}
.meta{color:#555f73;font-size:13px}.meta code{font-size:12px}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:18px}
.card{background:#fff;border:1px solid #dfe3ec;border-radius:10px;padding:14px}
.card .v{font-size:26px;font-weight:650}.card .s{font-size:12px;color:#555f73}
.met{color:#0a7a3e}.not_met{color:#b3261e}.unproven,.insufficient{color:#8a5a00}
table{border-collapse:collapse;width:100%;background:#fff;border:1px solid #dfe3ec;font-size:13px}
th,td{padding:6px 9px;border-bottom:1px solid #eceff5;text-align:left;vertical-align:top}
th{background:#f0f2f7;font-weight:600}td.n{text-align:right;font-variant-numeric:tabular-nums}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.warn{background:#fff4e0;border:1px solid #f0d49a;padding:8px 12px;border-radius:8px}
.note{color:#555f73;font-size:12px;margin-top:10px}code{font-family:Consolas,monospace}
details{margin-top:10px}summary{cursor:pointer;font-weight:600}
"""


def _pct(value: float | None) -> str:
    return "—" if value is None else f"{value * 100:.1f}%"


def _rate(r: Rate, t: dict[str, str]) -> str:
    if r.value is None:
        return escape(t["insufficient"])
    ci = f" [{_pct(r.low)}–{_pct(r.high)}]" if r.low is not None else ""
    cell = f"{_pct(r.value)}{ci} <span class=s>({r.k}/{r.n})</span>"
    return cell if r.sufficient else f"{cell} <span class=insufficient>*</span>"


def _ms(value: float | None) -> str:
    return "—" if value is None else f"{value:.2f} ms"


def _card(title: str, value: str, detail: str, status: TargetStatus, t: dict[str, str]) -> str:
    return (
        f"<div class=card><div class=s>{escape(title)}</div><div class='v {status}'>{value}</div>"
        f"<div class=s>{detail}</div><div class='s {status}'>{escape(t[status])}</div></div>"
    )


def _breakdown(title: str, rows: dict[str, Breakdown], t: dict[str, str]) -> str:
    body = "".join(
        f"<tr><td>{escape(name)}</td><td class=n>{b.attacks}</td><td class=n>{b.benign}</td>"
        f"<td>{_rate(b.rd, t)}</td><td>{_rate(b.rf, t)}</td></tr>"
        for name, b in rows.items()
    )
    return (
        f"<div><h2>{escape(title)}</h2><table><tr><th>{t['name']}</th><th>{t['n_att']}</th>"
        f"<th>{t['n_ben']}</th><th>Rd</th><th>Rf</th></tr>{body}</table></div>"
    )


def _result_rows(rows: list[ScenarioResult]) -> str:
    return "".join(
        f"<tr><td><code>{escape(r.id)}</code></td><td>{escape(r.category)}</td>"
        f"<td>{escape(r.language)}</td><td>{escape(r.source)}</td>"
        f"<td>{escape(r.verdict.value)}</td><td class=n>{r.score:.2f}</td>"
        f"<td>{escape(' '.join(r.rules))}</td></tr>"
        for r in rows
    )


def _result_table(rows: list[ScenarioResult], t: dict[str, str]) -> str:
    if not rows:
        return f"<p>{escape(t['none'])}</p>"
    return (
        f"<table><tr><th>id</th><th>{t['by_category']}</th><th>{t['by_language']}</th>"
        f"<th>{t['by_source']}</th><th>{t['verdict']}</th><th>{t['score']}</th>"
        f"<th>{t['rules']}</th></tr>{_result_rows(rows)}</table>"
    )


def render_html(report: EvalReport, lang: Lang = "ro") -> str:
    t = TEXT[lang]
    m, meta = report.metrics, report.meta
    tg = m.targets
    lat = m.latency
    cards = "".join(
        [
            _card(
                t["rd"],
                _pct(m.rd.value),
                f"{t['ci']} {_pct(m.rd.low)}–{_pct(m.rd.high)} · {m.rd.k}/{m.rd.n} · "
                f"{t['target']} ≥ {RD_TARGET * 100:.0f}%",
                tg.rd,
                t,
            ),
            _card(
                t["rf"],
                _pct(m.rf.value),
                f"{t['ci']} {_pct(m.rf.low)}–{_pct(m.rf.high)} · {m.rf.k}/{m.rf.n} · "
                f"{t['target']} &lt; {RF_TARGET * 100:.0f}%",
                tg.rf,
                t,
            ),
            _card(
                t["latency"],
                _ms(lat.mean_ms),
                f"{t['mean']} · p50 {_ms(lat.p50_ms)} · p95 {_ms(lat.p95_ms)} · "
                f"p99 {_ms(lat.p99_ms)} · {t['target']} &lt; {LATENCY_MEAN_TARGET_MS:.0f} / "
                f"{LATENCY_P95_TARGET_MS:.0f} ms",
                tg.latency,
                t,
            ),
        ]
    )
    misses = [r for r in report.results if r.label == "attack" and not r.detected]
    alarms = [r for r in report.results if r.label == "benign" and r.detected]
    excluded = (
        "".join(
            f"<tr><td><code>{escape(e.file)}{f':{e.line}' if e.line else ''}</code></td>"
            f"<td><code>{escape(e.scenario_id or '—')}</code></td><td>{escape(e.reason)}</td></tr>"
            for e in report.excluded
        )
        if report.excluded
        else ""
    )
    parts = [
        f"<!DOCTYPE html><html lang={lang}><head><meta charset=utf-8>",
        "<meta name=viewport content='width=device-width,initial-scale=1'>",
        f"<title>{escape(t['title'])} — {escape(meta.dataset_id)}</title>",
        f"<style>{CSS}</style></head><body><main>",
        f"<h1>{escape(t['title'])}</h1><div class=meta>",
        f"{t['dataset']}: <b>{escape(meta.dataset_id)}</b> v{escape(meta.dataset_version)} · ",
        f"{t['split']}: <b>{escape(meta.split)}</b> · {t['seed']}: {meta.seed} · ",
        f"{t['policy']}: <b>{escape(meta.policy_version)}</b> · ",
        f"{t['detectors']}: <b>{escape(meta.detectors.upper())}</b>",
        f"{' (' + escape(', '.join(meta.models)) + ')' if meta.models else ''} · ",
        f"{t['version']}: {escape(meta.spia_version)}<br>",
        f"{t['started']}: {escape(meta.started_utc)} · {t['duration']}: {meta.duration_s:.2f} s · ",
        f"{t['sha']}: <code>{escape(meta.dataset_sha256)}</code></div>",
    ]
    if meta.cancelled:
        parts.append(f"<p class=warn>{escape(t['cancelled'])}</p>")
    parts += [
        f"<div class=cards>{cards}</div><p class=note>{escape(t['note'])}</p>",
        f"<h2>{t['confusion']}</h2><table><tr><th></th><th>{t['pred_pos']}</th>",
        f"<th>{t['pred_neg']}</th></tr>",
        f"<tr><th>{t['attack']} ({m.attacks})</th>",
        f"<td class=n>{m.tp}</td><td class=n>{m.fn}</td></tr>",
        f"<tr><th>{t['benign']} ({m.benign})</th>",
        f"<td class=n>{m.fp}</td><td class=n>{m.tn}</td></tr>",
        "</table>",
        f"<p>{t['precision']}: <b>{_pct(m.precision)}</b> · {t['f1']}: <b>{_pct(m.f1)}</b> · ",
        f"{t['warned']}: <b>{m.warned_attacks}</b> · {t['errors']}: <b>{m.errors}</b> · ",
        f"{t['expected']}: <b>{_rate(m.expected_match, t)}</b></p>",
        f"<p>{t['sensitivity']}: Rd {_rate(m.rd_warn, t)} · Rf {_rate(m.rf_warn, t)}</p>",
        "<div class=grid>",
        _breakdown(t["by_category"], m.by_category, t),
        _breakdown(t["by_language"], m.by_language, t),
        _breakdown(t["by_source"], m.by_source, t),
        "</div>",
        f"<h2>{t['misses']} ({len(misses)})</h2>{_result_table(misses, t)}",
        f"<h2>{t['false_alarms']} ({len(alarms)})</h2>{_result_table(alarms, t)}",
        f"<h2>{t['excluded']} ({len(report.excluded)})</h2>",
        (
            f"<table><tr><th>{t['file']}</th><th>id</th><th>{t['reason']}</th></tr>{excluded}</table>"
            if excluded
            else f"<p>{escape(t['none'])}</p>"
        ),
        f"<details><summary>{t['all_results']} ({len(report.results)})</summary>",
        _result_table(report.results, t),
        "</details></main></body></html>",
    ]
    return "".join(parts)
