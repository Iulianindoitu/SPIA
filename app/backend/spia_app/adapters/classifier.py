"""S2 classifier adapter: Horizon-Labs prompt-injection-guard on ONNX Runtime (CPU).

The model is pinned (repository, revision and the SHA-256 of every file at that revision),
downloaded once into ``data_dir/models/<name>`` and verified before it is loaded
(ARCHITECTURE §9.2, CM-09). ``tokenizer.json`` contains the model's own obfuscation
normalizer (Unicode smuggling, ANSI escapes), so no extra pre-processing is needed.

Long texts are scored in token windows with overlap; the score of a text is the highest
window score, and the window that produced it is reported (ARCHITECTURE §4: S2, RF04, RF06).
"""

from __future__ import annotations

import hashlib
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import httpx
import numpy as np

from spia_core.detectors.classifier import WindowScore

HF = "https://huggingface.co"


@dataclass(frozen=True)
class ModelFile:
    path: str
    sha256: str
    size: int


@dataclass(frozen=True)
class ModelSpec:
    name: str  # folder under data_dir/models and the detector's model id
    repo: str
    revision: str
    license: str
    files: tuple[ModelFile, ...]
    onnx: str  # which file is the network

    @property
    def total_bytes(self) -> int:
        return sum(f.size for f in self.files)


# Horizon-Labs/prompt-injection-guard-small v2.7.1 (tokenizer security fix of 2026-11-29),
# int8-embedding ONNX: half the size of fp32, same decisions on the authors' checks.
# Hashes: the Hugging Face LFS SHA-256 of each file at this exact revision (checked
# 2026-12-07). The repo's own SHA256SUMS is stale for tokenizer.json and the ONNX files (it
# matches config.json only), so it is not used.
HL_SMALL = ModelSpec(
    name="hl-pig-small-v2.7.1-q",
    repo="Horizon-Labs/prompt-injection-guard-small",
    revision="b8913c48ad49cc55f5bd021410ea9af57583d937",
    license="Apache-2.0",
    files=(
        ModelFile(
            "config.json",
            "d6264037c9aa4b3d821c1c9a0329572033adbdb622788ecca91c3636066d9622",
            2031,
        ),
        ModelFile(
            "tokenizer.json",
            "d7b0f29200689f4cfd05500ca27aefde6b640efed487b8d9f8f7005beeac61b1",
            34388095,
        ),
        ModelFile(
            "onnx/model_quantized.onnx",
            "5e4511b71f5010358ea714c3dd829187f3c11f3dbbf7f59bf5746b74ed804ef7",
            268409234,
        ),
    ),
    onnx="onnx/model_quantized.onnx",
)

MODELS = {HL_SMALL.name: HL_SMALL}


class ModelUnavailable(Exception):
    """The model is not downloaded, or a file does not match its pinned hash."""


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def model_dir(base: Path, spec: ModelSpec) -> Path:
    return base / spec.name


def is_installed(base: Path, spec: ModelSpec) -> bool:
    folder = model_dir(base, spec)
    return all(
        (folder / f.path).is_file() and (folder / f.path).stat().st_size == f.size
        for f in spec.files
    )


def verify(base: Path, spec: ModelSpec) -> None:
    folder = model_dir(base, spec)
    for f in spec.files:
        target = folder / f.path
        if not target.is_file():
            raise ModelUnavailable(f"missing: {f.path}")
        if sha256_file(target) != f.sha256:
            raise ModelUnavailable(f"hash mismatch: {f.path}")


def download(
    base: Path,
    spec: ModelSpec,
    progress: Callable[[int, int], None] | None = None,
    client: httpx.Client | None = None,
) -> Path:
    """Download every file of ``spec`` at its pinned revision and check its SHA-256.

    A file is written to ``*.part`` and renamed only after its hash matches, so an interrupted
    or tampered download never ends up looking installed.
    """
    folder = model_dir(base, spec)
    total, done = spec.total_bytes, 0
    http = client or httpx.Client(follow_redirects=True, timeout=httpx.Timeout(60.0, read=300.0))
    try:
        for f in spec.files:
            target = folder / f.path
            if (
                target.is_file()
                and target.stat().st_size == f.size
                and sha256_file(target) == f.sha256
            ):
                done += f.size
                if progress:
                    progress(done, total)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            part = target.with_name(target.name + ".part")
            digest = hashlib.sha256()
            url = f"{HF}/{spec.repo}/resolve/{spec.revision}/{f.path}"
            with http.stream("GET", url) as resp, part.open("wb") as out:
                resp.raise_for_status()
                for chunk in resp.iter_bytes(1 << 20):
                    out.write(chunk)
                    digest.update(chunk)
                    done += len(chunk)
                    if progress:
                        progress(done, total)
            if digest.hexdigest() != f.sha256:
                part.unlink(missing_ok=True)
                raise ModelUnavailable(f"hash mismatch after download: {f.path}")
            part.replace(target)
    finally:
        if client is None:
            http.close()
    return folder


class OnnxClassifier:
    """Scores texts with the ONNX network; thread-safe, loaded once.

    ``threads`` bounds ONNX Runtime's intra-op pool, so a long document does not take
    every core of the laptop (the user's resource plan, PROJECT_CONTEXT §6).

    ``batch`` is 1: windows run one after another. Measured on the CPU (stage 13), a batch
    pads every window to the longest one and the quantised attention then costs far more:
    a 2 000-character text (one full window + a short one) took ~615 ms in a batch of 2 or 8
    and ~150-260 ms one by one; a 20 000-character document 3.3-3.7 s vs 2.7 s. This was
    the "S2 on long inputs" limitation of RNF01.
    """

    def __init__(
        self,
        base: Path,
        spec: ModelSpec = HL_SMALL,
        *,
        threads: int = 4,
        window_tokens: int = 512,
        stride_tokens: int = 64,
        batch: int = 1,
        check_hashes: bool = True,
    ) -> None:
        import onnxruntime as ort
        from tokenizers import Tokenizer

        folder = model_dir(base, spec)
        if check_hashes:
            verify(base, spec)
        elif not is_installed(base, spec):
            raise ModelUnavailable("not installed")
        self.spec = spec
        self.model_id = spec.name
        self.window_tokens = window_tokens
        self.stride_tokens = stride_tokens
        self.batch = batch
        self._tok = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self._tok.no_padding()
        self._tok.no_truncation()
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        opts.inter_op_num_threads = 1
        opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        # No memory arena: a long document would otherwise keep its large buffers allocated
        # (+760 MB measured vs +390 MB at load), against the ~1 GB budget of RNF04.
        opts.enable_cpu_mem_arena = False
        self._sess = ort.InferenceSession(
            str(folder / spec.onnx), sess_options=opts, providers=["CPUExecutionProvider"]
        )
        self._inputs = {i.name for i in self._sess.get_inputs()}
        # The special tokens the tokenizer itself adds (<bos> ... <eos> for this model).
        framing = self._tok.encode("", add_special_tokens=True).ids
        if len(framing) != 2:
            raise ModelUnavailable(f"unexpected special tokens: {framing}")
        self._cls, self._sep = framing
        self._pad = self._tok.token_to_id("<pad>") or self._tok.token_to_id("[PAD]") or 0
        self._lock = threading.Lock()

    def _windows(self, text: str) -> list[tuple[list[int], int, int]]:
        """Token windows of at most ``window_tokens`` (with [CLS]/[SEP]) and their char spans."""
        enc = self._tok.encode(text, add_special_tokens=False)
        ids, offsets = enc.ids, enc.offsets
        body = self.window_tokens - 2
        if not ids:
            return [([self._cls, self._sep], 0, 0)]
        out: list[tuple[list[int], int, int]] = []
        start = 0
        while True:
            end = min(start + body, len(ids))
            out.append(
                ([self._cls, *ids[start:end], self._sep], offsets[start][0], offsets[end - 1][1])
            )
            if end >= len(ids):
                return out
            start = end - self.stride_tokens

    def score(self, text: str) -> WindowScore:
        windows = self._windows(text)
        best = WindowScore(score=0.0, start=0, end=0, windows=len(windows))
        t0 = time.perf_counter()
        for i in range(0, len(windows), self.batch):
            chunk = windows[i : i + self.batch]
            width = max(len(w[0]) for w in chunk)
            ids = np.full((len(chunk), width), self._pad, dtype=np.int64)
            mask = np.zeros((len(chunk), width), dtype=np.int64)
            for row, (toks, _, _) in enumerate(chunk):
                ids[row, : len(toks)] = toks
                mask[row, : len(toks)] = 1
            feed = {"input_ids": ids, "attention_mask": mask}
            feed = {k: v for k, v in feed.items() if k in self._inputs}
            with self._lock:
                logits = self._sess.run(None, feed)[0]
            z = logits - logits.max(axis=1, keepdims=True)
            probs = np.exp(z) / np.exp(z).sum(axis=1, keepdims=True)
            for row, p in enumerate(probs[:, 1]):
                if float(p) > best.score:
                    _, s, e = chunk[row]
                    best = WindowScore(score=float(p), start=s, end=e, windows=len(windows))
        return WindowScore(
            score=round(best.score, 6),
            start=best.start,
            end=best.end,
            windows=best.windows,
            ms=round((time.perf_counter() - t0) * 1000, 3),
        )
