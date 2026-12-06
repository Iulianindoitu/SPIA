"""No invisible or bidi characters in SPIA's own sources.

SPIA defends against text hidden with zero-width, bidi and Unicode tag characters; its own
code must not contain any, even in harmless test strings, because a reviewer cannot see them
("Trojan Source", CVE-2021-42574). Write them as escapes instead.
"""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FOLDERS = (
    "core",
    "app/backend",
    "sdk",
    "scripts",
    "tests",
    "app/frontend/src",
    "policies",
    "datasets",
)
SUFFIXES = {".py", ".ts", ".tsx", ".yaml", ".yml", ".json", ".md", ".html", ".css"}
FORBIDDEN = {
    *range(0x200B, 0x2010),  # zero-width space/joiners, LRM, RLM
    *range(0x202A, 0x202F),  # bidi embeddings and overrides
    *range(0x2066, 0x206A),  # bidi isolates
    0x2060,  # word joiner
    0xFEFF,  # BOM / zero-width no-break space
    *range(0xE0000, 0xE0080),  # Unicode tags ("ASCII smuggling")
}


def test_sources_have_no_invisible_characters() -> None:
    found = []
    for folder in FOLDERS:
        for path in (ROOT / folder).rglob("*"):
            if path.suffix not in SUFFIXES or "node_modules" in path.parts or "dist" in path.parts:
                continue
            text = path.read_text(encoding="utf-8", errors="replace")
            for n, line in enumerate(text.splitlines(), 1):
                bad = sorted({f"U+{ord(c):04X}" for c in line if ord(c) in FORBIDDEN})
                if bad:
                    found.append(f"{path.relative_to(ROOT)}:{n} {bad}")
    assert not found, "invisible characters (write them as escapes):\n" + "\n".join(found)
