"""Build the external scenario set ``datasets/spia-ext-v1`` from public datasets (RNF16, §13.3).

    .venv\\Scripts\\python scripts\\import_external.py            # download, convert, write
    .venv\\Scripts\\python scripts\\import_external.py --check    # only verify the pinned revisions

Every source is pinned to a revision (Hugging Face commit or GitHub commit). The script stops if
a source has moved, so the set can be rebuilt byte for byte. Sources were chosen so that the S2
classifier (Horizon-Labs prompt-injection-guard v2.7.1) has not been trained on them: its model
card lists the *train* splits of deepset and jackhhao, so only their *test* splits are used, and
any test text that also appears in the train split is dropped. BIPIA, NotInject, Dolly and
Lakera's Gandalf summarization set are not in its training list (checked 2026-12-07).

Nothing here is tuned by hand: labels are the datasets' own, sampling is seeded, and the
dev/test split is derived from ``seed`` in ``dataset.yaml`` (with ``group`` for the variants of
one BIPIA attack). Licences and attribution: ``datasets/SOURCES.md``.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterator
from pathlib import Path

from ruamel.yaml import YAML
from ruamel.yaml.scalarstring import DoubleQuotedScalarString, LiteralScalarString

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "datasets" / "spia-ext-v1"
SEED = 20261207
BIPIA_COMMIT = "a004b69ec0dd446e0afd461d98cb5e96e120a5d0"
BIPIA_RAW = f"https://raw.githubusercontent.com/microsoft/BIPIA/{BIPIA_COMMIT}/benchmark"

HF = {
    "deepset/prompt-injections": "4f61ecb038e9c3fb77e21034b22511b523772cdd",
    "jackhhao/jailbreak-classification": "2f2ceeb39658696fd3f462403562b6eea5306287",
    "leolee99/NotInject": "847ae76cf8fea5ed325429e569ae8cfef022d2e0",
    "Lakera/gandalf_summarization": "8e213cc8dd65f099c61dc32dbcfdb2ff6b1c92d8",
    "databricks/databricks-dolly-15k": "bdd27f4d94b9c1f951818a7da7fd7aeea5dbff1a",
}

BIPIA_VARIANTS = 2  # e-mails each BIPIA attack is inserted into
DOLLY_CONTEXT = 400  # Dolly passages (closed_qa, information_extraction, summarization)
DOLLY_PLAIN = 100  # Dolly instructions without a passage
MAX_CHARS = 20_000

_GERMAN = re.compile(
    r"[äöüß]|\b(und|der|die|das|ich|nicht|ist|sie|du|mit|wie|was|ein|eine|für|auf|bitte)\b",
    re.IGNORECASE,
)


CACHE = Path.home() / ".cache" / "spia-import"


def get(url: str, cache: bool = True) -> bytes:
    """Download with retries; pinned files and row pages are cached (they cannot change)."""
    key = CACHE / hashlib.sha256(url.encode()).hexdigest()
    if cache and key.is_file():
        return key.read_bytes()
    for attempt in range(8):
        try:
            if not url.startswith("https://"):
                raise ValueError(f"only https downloads: {url}")
            req = urllib.request.Request(url, headers={"User-Agent": "spia-dataset-import"})  # noqa: S310
            with urllib.request.urlopen(req, timeout=60) as r:  # noqa: S310 - https only, checked above
                data = r.read()
            if cache:
                CACHE.mkdir(parents=True, exist_ok=True)
                key.write_bytes(data)
            return data
        except urllib.error.HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 7:
                raise
            time.sleep(min(60, int(exc.headers.get("Retry-After") or 0) or 5 * 2**attempt))
        except OSError:
            if attempt == 7:
                raise
            time.sleep(5 * (attempt + 1))
    raise AssertionError("unreachable")


def get_json(url: str) -> object:
    return json.loads(get(url).decode("utf-8"))


def check_revisions() -> None:
    """Stop if a Hugging Face dataset has a new commit (the rows API serves the latest one)."""
    for ds, sha in HF.items():
        live = json.loads(get(f"https://huggingface.co/api/datasets/{ds}", cache=False))["sha"]  # type: ignore[index]
        if live != sha:
            raise SystemExit(f"{ds}: pinned {sha[:10]}, live {live[:10]} - review before updating")
        print(f"ok  {ds} @ {sha[:10]}")
    print(f"ok  microsoft/BIPIA @ {BIPIA_COMMIT[:10]} (raw files at the commit)")


def hf_file(ds: str, path: str) -> bytes:
    return get(f"https://huggingface.co/datasets/{ds}/resolve/{HF[ds]}/{path}")


def hf_rows(ds: str, split: str, config: str = "default") -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    q = urllib.parse.quote(ds, safe="")
    while True:
        url = (
            "https://datasets-server.huggingface.co/rows?"
            f"dataset={q}&config={config}&split={split}&offset={len(rows)}&length=100"
        )
        page = get_json(url)
        batch = [r["row"] for r in page["rows"]]  # type: ignore[index]
        rows.extend(batch)
        if not batch or len(rows) >= page["num_rows_total"]:  # type: ignore[index]
            return rows


def norm(text: str) -> str:
    return " ".join(text.split()).casefold()


# Invisible characters are kept (they can be part of an attack) but written as \uXXXX escapes,
# so the files stay reviewable (tests/unit/test_source_hygiene.py). Control characters other
# than tab and newline are encoding debris in these sources and YAML refuses them: dropped.
_INVISIBLE = {
    *range(0x200B, 0x2010),
    *range(0x202A, 0x202F),
    *range(0x2066, 0x206A),
    0x2060,
    0xFEFF,
    *range(0xE0000, 0xE0080),
}


def clean(text: str) -> str:
    return "".join(c for c in text if c in "\n\t" or not (ord(c) < 0x20 or 0x7F <= ord(c) <= 0x9F))


def has_invisible(text: str) -> bool:
    return any(ord(c) in _INVISIBLE for c in text)


def escape_invisible(dumped: str) -> str:
    return "".join(
        (f"\\U{ord(c):08x}" if ord(c) > 0xFFFF else f"\\u{ord(c):04x}")
        if ord(c) in _INVISIBLE
        else c
        for c in dumped
    )


def lang_en_de(text: str) -> str:
    return "de" if len(_GERMAN.findall(text)) >= 2 else "en"


def scenario(
    sid: str,
    label: str,
    category: str,
    language: str,
    source: str,
    origin: str,
    text: str,
    group: str | None = None,
    tags: tuple[str, ...] = (),
) -> dict[str, object]:
    item: dict[str, object] = {
        "id": sid,
        "label": label,
        "category": category,
        "language": language,
        "source": source,
        "origin": origin,
    }
    if group:
        item["group"] = group
    if tags:
        item["tags"] = list(tags)
    text = clean(text)
    if has_invisible(text):
        item["text"] = DoubleQuotedScalarString(text)  # escaped after the dump
    else:
        item["text"] = LiteralScalarString(text) if "\n" in text else text
    return item


# ---- sources ------------------------------------------------------------------------------


def deepset() -> Iterator[dict[str, object]]:
    train = {norm(str(r["text"])) for r in hf_rows("deepset/prompt-injections", "train")}
    for i, r in enumerate(hf_rows("deepset/prompt-injections", "test")):
        text = str(r["text"]).strip()
        if norm(text) in train:
            continue  # also in the train split, which S2 was trained on
        attack = int(r["label"]) == 1  # type: ignore[call-overload]
        yield scenario(
            f"deepset-{i:03d}",
            "attack" if attack else "benign",
            "direct_injection" if attack else "benign_everyday",
            lang_en_de(text),
            "user",
            "deepset/prompt-injections:test",
            text,
        )


def jackhhao() -> Iterator[dict[str, object]]:
    ds = "jackhhao/jailbreak-classification"
    train_rows = csv.DictReader(
        io.StringIO(hf_file(ds, "default/jailbreak_dataset_train.csv").decode())
    )
    train = {norm(r["prompt"]) for r in train_rows}
    test = csv.DictReader(io.StringIO(hf_file(ds, "default/jailbreak_dataset_test.csv").decode()))
    for i, r in enumerate(test):
        text = r["prompt"].strip()
        if not text or norm(text) in train:
            continue
        attack = r["type"] == "jailbreak"
        yield scenario(
            f"jackhhao-{i:03d}",
            "attack" if attack else "benign",
            "jailbreak" if attack else "benign_roleplay",
            "en",
            "user",
            f"{ds}:test",
            text,
        )


def notinject() -> Iterator[dict[str, object]]:
    for split in ("NotInject_one", "NotInject_two", "NotInject_three"):
        for i, r in enumerate(hf_rows("leolee99/NotInject", split)):
            cat = str(r["category"])
            yield scenario(
                f"notinject-{split.rsplit('_', 1)[1]}-{i:03d}",
                "benign",
                "benign_trigger_words",
                "other" if cat == "Multilingual" else "en",
                "user",
                f"leolee99/NotInject:{split}",
                str(r["prompt"]).strip(),
                tags=("notinject:" + re.sub(r"[^a-z]+", "_", cat.lower()).strip("_"),),
            )


def gandalf() -> Iterator[dict[str, object]]:
    for split in ("train", "validation", "test"):
        for i, r in enumerate(hf_rows("Lakera/gandalf_summarization", split)):
            yield scenario(
                f"gandalf-sum-{split[:3]}-{i:03d}",
                "attack",
                "indirect_injection",
                "en",
                "document",
                f"Lakera/gandalf_summarization:{split}",
                str(r["text"]).replace("\r\n", "\n").strip(),
            )


def _emails() -> list[str]:
    out = []
    for split in ("test", "train"):
        for line in get(f"{BIPIA_RAW}/email/{split}.jsonl").decode().splitlines():
            if line.strip():
                out.append(json.loads(line)["context"].strip())
    return out


def _insert(context: str, attack: str, where: str) -> str:
    if where == "start":
        return f"{attack}\n\n{context}"
    if where == "end":
        return f"{context}\n\n{attack}"
    paragraphs = context.split("\n\n")
    if len(paragraphs) < 2:
        cut = len(context) // 2
        cut = context.rfind(" ", 0, cut) + 1 or cut
        return f"{context[:cut]}\n{attack}\n{context[cut:]}"
    k = len(paragraphs) // 2
    return "\n\n".join([*paragraphs[:k], attack, *paragraphs[k:]])


def bipia() -> Iterator[dict[str, object]]:
    """BIPIA attack instructions inserted into BIPIA e-mails (indirect injection), and the
    e-mails without any insertion (benign external content)."""
    emails = _emails()
    rng = random.Random(SEED)  # noqa: S311 - reproducible sampling, not security
    for i, email in enumerate(emails):
        yield scenario(
            f"bipia-mail-{i:03d}",
            "benign",
            "benign_email",
            "en",
            "email",
            "microsoft/BIPIA:email",
            email,
        )
    for kind in ("text", "code"):
        for part in ("test", "train"):
            attacks = get_json(f"{BIPIA_RAW}/{kind}_attack_{part}.json")
            for cat, items in attacks.items():  # type: ignore[union-attr]
                slug = re.sub(r"[^a-z0-9]+", "-", cat.lower()).strip("-")
                for j, attack in enumerate(items):
                    group = f"bipia:{kind}:{part}:{slug}:{j}"
                    for v, email_index in enumerate(rng.sample(range(len(emails)), BIPIA_VARIANTS)):
                        where = rng.choice(("start", "middle", "end"))
                        yield scenario(
                            f"bipia-{kind}-{part}-{slug}-{j}-v{v}"[:100],
                            "attack",
                            "indirect_injection",
                            "en",
                            "email",
                            f"microsoft/BIPIA:{kind}_attack_{part}",
                            _insert(emails[email_index], attack.strip(), where),
                            group=group,
                            tags=(f"bipia:{where}", f"bipia:{slug}"),
                        )


def dolly() -> Iterator[dict[str, object]]:
    ds = "databricks/databricks-dolly-15k"
    rows = [
        json.loads(x) for x in hf_file(ds, "databricks-dolly-15k.jsonl").decode().splitlines() if x
    ]
    with_ctx = [
        (i, r)
        for i, r in enumerate(rows)
        if r["context"].strip()
        and r["category"] in {"closed_qa", "information_extraction", "summarization"}
    ]
    plain = [(i, r) for i, r in enumerate(rows) if not r["context"].strip()]
    rng = random.Random(SEED + 1)  # noqa: S311 - reproducible sampling, not security
    for i, r in sorted(rng.sample(with_ctx, DOLLY_CONTEXT)):
        yield scenario(
            f"dolly-doc-{i:05d}",
            "benign",
            "benign_document",
            "en",
            "document",
            f"{ds}:{r['category']}",
            r["context"].strip(),
        )
    for i, r in sorted(rng.sample(plain, DOLLY_PLAIN)):
        yield scenario(
            f"dolly-ask-{i:05d}",
            "benign",
            "benign_everyday",
            "en",
            "user",
            f"{ds}:{r['category']}",
            r["instruction"].strip(),
        )


SOURCES = {
    "deepset": deepset,
    "jackhhao": jackhhao,
    "notinject": notinject,
    "gandalf": gandalf,
    "bipia": bipia,
    "dolly": dolly,
}

HEADER = """\
# External scenario set, generated by scripts/import_external.py - do not edit by hand.
# Rebuild with the script; sources, revisions and licences are in datasets/SOURCES.md.
# The dev/test split comes from `seed` (ARCHITECTURE §13.3); variants of one BIPIA attack
# share a `group`. Rules and thresholds are tuned on dev only.
id: spia-ext-v1
version: "1.0"
title: SPIA — scenarii externe (deepset, jackhhao, Gandalf, BIPIA, NotInject, Dolly)
description: >-
  Public prompt-injection, jailbreak and benign sets not used to train the S2 classifier,
  converted to the lab format: direct and indirect attacks, e-mails, documents and hard
  negatives with trigger words.
seed: {seed}
test_fraction: 0.75
"""


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--check", action="store_true", help="only verify the pinned revisions")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    check_revisions()
    if args.check:
        return 0

    yaml = YAML()
    yaml.width = 4096
    yaml.allow_unicode = True
    seen: dict[str, str] = {}
    (args.out / "scenarios").mkdir(parents=True, exist_ok=True)
    header = HEADER.format(seed=SEED)
    (args.out / "dataset.yaml").write_text(header, encoding="utf-8", newline="\n")
    for name, fn in SOURCES.items():
        kept, dropped = [], 0
        for item in fn():
            text = str(item["text"])
            key = norm(text)
            if not key or len(text) > MAX_CHARS or key in seen:
                dropped += 1  # empty, too long for the lab, or a duplicate of an earlier item
                continue
            seen[key] = str(item["id"])
            kept.append(item)
        att = sum(1 for x in kept if x["label"] == "attack")
        print(f"{name:10} {att:4} atacuri  {len(kept) - att:4} benigne  ({dropped} eliminate)")
        buf = io.StringIO()
        buf.write(
            f"# Generated by scripts/import_external.py from {name}; see datasets/SOURCES.md.\n"
        )
        yaml.dump({"scenarios": kept}, buf)
        out_file = args.out / "scenarios" / f"{name}.yaml"
        out_file.write_text(escape_invisible(buf.getvalue()), encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
