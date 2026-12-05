from __future__ import annotations

import httpx

from spia_app.adapters.ollama import ProviderState
from tests.conftest import make_ollama, ollama_handler, refuse_connection


async def test_status_online_reports_version() -> None:
    client = make_ollama(ollama_handler)
    status = await client.status()
    assert status.state is ProviderState.ONLINE
    assert status.version == "0.40.5"
    assert status.latency_ms is not None and status.latency_ms >= 0
    await client.aclose()


async def test_list_models_parses_and_sorts() -> None:
    client = make_ollama(ollama_handler)
    result = await client.list_models()
    assert [m.name for m in result.models] == ["alpha:1b", "qwen3.6:35b"]
    qwen = result.models[1]
    assert qwen.size_bytes == 23_000_000_000
    assert qwen.quantization == "Q4_K_M"
    assert qwen.parameter_size == "35B"
    # nanosecond timestamps from Ollama are accepted (truncated to microseconds)
    assert qwen.modified_at is not None and qwen.modified_at.microsecond == 123456
    assert result.models[0].family is None
    await client.aclose()


async def test_unreachable_provider_is_a_status_not_an_exception() -> None:
    client = make_ollama(refuse_connection)
    result = await client.list_models()
    assert result.status.state is ProviderState.UNREACHABLE
    assert result.status.message_key == "provider.unreachable"
    assert result.models == []
    await client.aclose()


async def test_timeout_is_reported() -> None:
    def slow(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timeout", request=request)

    client = make_ollama(slow)
    status = await client.status()
    assert status.state is ProviderState.UNREACHABLE
    assert status.message_key == "provider.timeout"
    await client.aclose()


async def test_malformed_response_is_an_error_state() -> None:
    def broken(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=b"not json")

    client = make_ollama(broken)
    status = await client.status()
    assert status.state is ProviderState.ERROR
    await client.aclose()
