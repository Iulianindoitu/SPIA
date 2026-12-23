"""Is there a newer SPIA? Asked only when the user presses the button or has switched on the
check at start (RNF10: no outside connection without consent). Nothing is downloaded.
"""

from __future__ import annotations

import re
from typing import Literal

import httpx
from pydantic import BaseModel

from spia_app import __version__

REPO = "Iulianindoitu/SPIA"
LATEST = f"https://api.github.com/repos/{REPO}/releases/latest"
RELEASES = f"https://github.com/{REPO}/releases"
TIMEOUT_S = 6.0


class UpdateInfo(BaseModel):
    state: Literal["newer", "current", "none", "failed"]  # none = nothing published yet
    current: str = __version__
    latest: str | None = None
    url: str = RELEASES


def version_key(text: str) -> tuple[int, ...] | None:
    match = re.fullmatch(r"v?(\d+(?:\.\d+){0,3})", text.strip())
    if not match:
        return None
    parts = [int(n) for n in match[1].split(".")]
    return tuple(parts + [0] * (4 - len(parts)))


async def check(transport: httpx.AsyncBaseTransport | None = None) -> UpdateInfo:
    try:
        async with httpx.AsyncClient(transport=transport, timeout=TIMEOUT_S) as client:
            response = await client.get(LATEST, headers={"User-Agent": "SPIA"})
        if response.status_code == 404:
            return UpdateInfo(state="none")
        response.raise_for_status()
        tag = str(response.json()["tag_name"])
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        return UpdateInfo(state="failed")
    latest, mine = version_key(tag), version_key(__version__)
    if latest is None or mine is None:
        return UpdateInfo(state="failed")
    # The link is ours, not the one from the answer.
    return UpdateInfo(state="newer" if latest > mine else "current", latest=tag.removeprefix("v"))
