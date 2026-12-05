"""Hash chain of the audit log (RNF13, ARCHITECTURE §8.1).

    h0 = SHA-256("SPIA-GENESIS-v1")
    hk = SHA-256( h(k-1) ‖ "\\n" ‖ canonical(event_k) )

``canonical`` is a deterministic JSON serialization (keys sorted, no whitespace, UTF-8),
a subset of RFC 8785 sufficient for the values SPIA stores (strings, integers, booleans,
null and floats rounded by the producer). Changing, inserting or deleting any event breaks
every following hash, which ``verify_chain`` detects.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable
from dataclasses import dataclass

GENESIS = hashlib.sha256(b"SPIA-GENESIS-v1").hexdigest()


def canonical(value: object) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")


def link(prev_hash: str, event: dict[str, object]) -> str:
    return hashlib.sha256(prev_hash.encode("ascii") + b"\n" + canonical(event)).hexdigest()


@dataclass(frozen=True)
class ChainedEvent:
    seq: int
    body: dict[str, object]  # everything that is hashed
    prev_hash: str
    hash: str


@dataclass(frozen=True)
class ChainReport:
    ok: bool
    checked: int
    first_bad_seq: int | None = None
    reason: str | None = None


def verify_chain(events: Iterable[ChainedEvent], start_hash: str = GENESIS) -> ChainReport:
    expected_prev = start_hash
    checked = 0
    for ev in events:
        if ev.prev_hash != expected_prev:
            return ChainReport(False, checked, ev.seq, "broken_link")
        if link(ev.prev_hash, ev.body) != ev.hash:
            return ChainReport(False, checked, ev.seq, "hash_mismatch")
        expected_prev = ev.hash
        checked += 1
    return ChainReport(True, checked)
