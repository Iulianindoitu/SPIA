from __future__ import annotations

import asyncio

import httpx
import pytest

from spia_app import __version__
from spia_app.services.updates import RELEASES, check, version_key


@pytest.mark.parametrize(
    ("status", "body", "state"),
    [
        (200, {"tag_name": "v99.0", "html_url": "https://evil.example"}, "newer"),
        (200, {"tag_name": f"v{__version__}"}, "current"),
        (200, {"tag_name": "nightly"}, "failed"),
        (200, ["unexpected"], "failed"),
        (404, {}, "none"),
        (500, {}, "failed"),
    ],
)
def test_the_answer_of_github_is_read_carefully(status: int, body: object, state: str) -> None:
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(status, json=body)

    info = asyncio.run(check(httpx.MockTransport(answer)))
    assert info.state == state
    assert info.url == RELEASES  # never a link from the answer
    assert seen[0].headers["user-agent"] == "SPIA"


def test_without_internet_it_only_says_so() -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("offline", request=request)

    assert asyncio.run(check(httpx.MockTransport(refuse))).state == "failed"


def test_versions_are_compared_as_numbers() -> None:
    assert (version_key("v0.10.0") or ()) > (version_key("0.9") or ())
    assert version_key("1.0") == version_key("v1.0.0")
