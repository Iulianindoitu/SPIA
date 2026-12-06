"""Find the passages of a long document that matter for a question (BM25, no extra model).

A local model on the CPU reads ~30 prompt tokens per second, so a 100-page document cannot be
re-read for every question. The whole document is still analysed by SPIA and kept; for each
question the model receives the passages that best match it, from anywhere in the document,
plus the beginning (title, abstract, table of contents) for orientation.

Ranking is Okapi BM25 over word stems. Romanian is heavily inflected ("documentul",
"documentului", "documente"), so words are compared without diacritics and by their first
``STEM`` letters, which is a crude but language-independent stemmer that works for RO/EN/RU.
"""

from __future__ import annotations

import math
import re
import unicodedata
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache

PASSAGE_CHARS = 1500  # one passage ~ a few paragraphs
STEM = 6
K1, B = 1.4, 0.75
HEAD_CHARS = 2500  # the beginning of the document is always included

_WORD = re.compile(r"\w+", re.UNICODE)
_STOP = frozenset(
    (
        "și",
        "sau",
        "dar",
        "că",
        "ce",
        "cu",
        "de",
        "la",
        "în",
        "din",
        "pe",
        "pentru",
        "prin",
        "este",
        "sunt",
        "fost",
        "fi",
        "au",
        "a",
        "al",
        "ale",
        "ai",
        "un",
        "o",
        "unei",
        "unui",
        "niște",
        "mai",
        "foarte",
        "care",
        "cum",
        "când",
        "unde",
        "lui",
        "lor",
        "le",
        "îl",
        "îi",
        "ne",
        "vă",
        "se",
        "nu",
        "da",
        "acest",
        "această",
        "aceste",
        "acel",
        "acea",
        "aceea",
        "asta",
        "ăsta",
        "cel",
        "cea",
        "cei",
        "cele",
        "tot",
        "toate",
        "doar",
        "ca",
        "după",
        "the",
        "and",
        "or",
        "but",
        "that",
        "what",
        "with",
        "from",
        "for",
        "into",
        "this",
        "these",
        "those",
        "are",
        "was",
        "were",
        "been",
        "be",
        "have",
        "has",
        "had",
        "not",
        "you",
        "your",
        "our",
        "its",
        "their",
        "which",
        "who",
        "when",
        "where",
        "how",
        "can",
        "will",
        "would",
        "и",
        "в",
        "во",
        "не",
        "что",
        "он",
        "на",
        "я",
        "с",
        "со",
        "как",
        "а",
        "то",
        "все",
        "она",
        "так",
        "его",
        "но",
        "да",
        "ты",
        "к",
        "у",
        "же",
        "вы",
        "за",
        "бы",
        "по",
    )
)


def _fold(text: str) -> str:
    """Lower case without diacritics: ș/ş → s, ă → a, î → i."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


_STOP_FOLDED = frozenset(_fold(w) for w in _STOP)


def terms(text: str) -> list[str]:
    words = _WORD.findall(_fold(text))
    return [w[:STEM] for w in words if len(w) > 1 and w not in _STOP_FOLDED and not w.isdigit()]


@dataclass(frozen=True)
class Passage:
    start: int
    end: int


def passages(text: str, size: int = PASSAGE_CHARS) -> list[Passage]:
    """Consecutive passages of about ``size`` characters, cut at paragraph or line ends."""
    out: list[Passage] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            for sep in ("\n\n", "\n", ". ", " "):
                cut = text.rfind(sep, start + size // 2, end)
                if cut >= 0:
                    end = cut + len(sep)
                    break
        out.append(Passage(start, end))
        start = end
    return out


class Index:
    def __init__(self, text: str) -> None:
        self.text = text
        self.passages = passages(text)
        self.tf = [Counter(terms(text[p.start : p.end])) for p in self.passages]
        self.lengths = [sum(c.values()) for c in self.tf]
        self.avg = (sum(self.lengths) / len(self.lengths)) if self.lengths else 0.0
        df: Counter[str] = Counter()
        for c in self.tf:
            df.update(c.keys())
        n = len(self.passages)
        self.idf = {t: math.log(1 + (n - f + 0.5) / (f + 0.5)) for t, f in df.items()}

    def scores(self, query: str) -> list[float]:
        q = set(terms(query))
        result = []
        for tf, length in zip(self.tf, self.lengths, strict=True):
            s = 0.0
            norm = K1 * (1 - B + B * length / self.avg) if self.avg else K1
            for term in q:
                f = tf.get(term, 0)
                if f:
                    s += self.idf.get(term, 0.0) * f * (K1 + 1) / (f + norm)
            result.append(s)
        return result


@lru_cache(maxsize=16)
def index_for(text: str) -> Index:
    """Indexes are cached: follow-up questions about the same document reuse them."""
    return Index(text)


def select(text: str, query: str, budget: int) -> str:
    """Up to ``budget`` characters of ``text``: the beginning plus the best passages for
    ``query``, in document order, each marked with its position in the document."""
    if len(text) <= budget:
        return text
    index = index_for(text)
    head_end = 0
    chosen: set[int] = set()
    for i, p in enumerate(index.passages):  # always keep the beginning
        if p.end > min(HEAD_CHARS, budget // 4):
            break
        chosen.add(i)
        head_end = p.end
    used = head_end
    scores = index.scores(query)
    ranked = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)
    for i in ranked:
        if scores[i] <= 0:
            break
        if i in chosen:
            continue
        size = index.passages[i].end - index.passages[i].start
        if used + size > budget:
            continue
        chosen.add(i)
        used += size
        # the passage right after a strong hit often finishes its thought
        nxt = i + 1
        if nxt < len(index.passages) and nxt not in chosen:
            size = index.passages[nxt].end - index.passages[nxt].start
            if used + size <= budget and scores[nxt] > 0:
                chosen.add(nxt)
                used += size
    parts: list[str] = []
    prev = -1
    total = len(text)
    for i in sorted(chosen):
        p = index.passages[i]
        if i != prev + 1:
            parts.append(f"[… fragment de la {round(100 * p.start / total)}% din document …]")
        parts.append(text[p.start : p.end].strip())
        prev = i
    if prev != len(index.passages) - 1:
        parts.append("[… restul documentului nu este inclus aici …]")
    return "\n\n".join(parts)


# ---- whole-document summaries (map step) -------------------------------------------------

_SUMMARY_INTENT = re.compile(
    r"\b(rezum\w*|sumar\w*|sintez\w*|summar\w*|overview|tl;?dr|"
    r"despre ce (e|este|vorbeste|trateaza)|ce contine|idei\w* principal\w*|main points|"
    r"tot documentul|intregul document|whole document|entire document|"
    r"резюм\w*|кратко\w*)",
    re.IGNORECASE,
)


def wants_summary(question: str) -> bool:
    return bool(_SUMMARY_INTENT.search(_fold(question)))


def map_chunks(text: str, size: int) -> list[str]:
    """The whole document as consecutive chunks of at most ``size`` characters."""
    out: list[str] = []
    current: list[str] = []
    length = 0
    for p in passages(text):
        piece = text[p.start : p.end]
        if current and length + len(piece) > size:
            out.append("".join(current))
            current, length = [], 0
        current.append(piece)
        length += len(piece)
    if current:
        out.append("".join(current))
    return out
