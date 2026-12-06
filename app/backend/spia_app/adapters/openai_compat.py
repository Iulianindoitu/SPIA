"""External model providers through the OpenAI-compatible API (RF32, RF33, RNF11, RNF12).

One adapter covers Gemini (its OpenAI-compatible endpoint), OpenAI, and local servers such
as LM Studio or Lemonade (CM-12, NPU). It exposes the same ``chat_stream`` as the Ollama
client, so the protected chat does not care where the model runs: SPIA's analysis happens
before the call either way. API keys never touch a file or the database (RNF12): they are
read from the key store (Windows Credential Manager) for every request.

``ModelRouter`` sends a model named ``<provider>:<model>`` (for example
``gemini:gemini-2.5-flash``) to that provider and every other model to Ollama.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import re
from collections.abc import AsyncIterator, Callable
from typing import Any, Protocol
from urllib.parse import urlparse

import httpx
from pydantic import BaseModel, Field, field_validator

from spia_app.adapters.ollama import (
    ChatChunk,
    ChatTurn,
    ModelInfo,
    OllamaClient,
    ProviderError,
    ProviderState,
    ProviderStatus,
)

NAME = re.compile(r"^[a-z][a-z0-9-]{1,30}$")


class ProviderConfig(BaseModel):
    """What is saved about a provider (no secret here: the key lives in the key store)."""

    name: str
    base_url: str
    models: list[str] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        if not NAME.match(v) or v == "ollama":
            raise ValueError("name: 2-31 lower-case letters, digits or '-' (not 'ollama')")
        return v

    @field_validator("base_url")
    @classmethod
    def _url(cls, v: str) -> str:
        u = urlparse(v)
        local = u.hostname in ("127.0.0.1", "localhost", "::1")
        # RNF11: TLS for anything that leaves the computer; plain HTTP only on loopback.
        if u.scheme != "https" and not (u.scheme == "http" and local):
            raise ValueError("base_url must be https:// (http:// only for a local server)")
        if not u.hostname:
            raise ValueError("base_url needs a host")
        return v.rstrip("/")


class KeyStore(Protocol):
    def get(self, name: str) -> str | None: ...
    def set(self, name: str, value: str) -> None: ...
    def delete(self, name: str) -> None: ...


class KeyringStore:
    """Windows Credential Manager through ``keyring`` (RNF12)."""

    SERVICE = "SPIA"

    def get(self, name: str) -> str | None:
        import keyring

        return keyring.get_password(self.SERVICE, f"provider:{name}")

    def set(self, name: str, value: str) -> None:
        import keyring

        keyring.set_password(self.SERVICE, f"provider:{name}", value)

    def delete(self, name: str) -> None:
        import keyring
        from keyring.errors import PasswordDeleteError

        with contextlib.suppress(PasswordDeleteError):
            keyring.delete_password(self.SERVICE, f"provider:{name}")


class MemoryKeyStore:
    """For tests and for SPIA_SECRETS=memory: nothing persists."""

    def __init__(self) -> None:
        self._data: dict[str, str] = {}

    def get(self, name: str) -> str | None:
        return self._data.get(name)

    def set(self, name: str, value: str) -> None:
        self._data[name] = value

    def delete(self, name: str) -> None:
        self._data.pop(name, None)


class OpenAICompatClient:
    def __init__(
        self,
        config: ProviderConfig,
        api_key: Callable[[], str | None],
        timeout_s: float = 10.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.config = config
        self._key = api_key
        self._client = httpx.AsyncClient(
            base_url=config.base_url, timeout=timeout_s, transport=transport
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    def _headers(self) -> dict[str, str]:
        key = self._key()
        return {"Authorization": f"Bearer {key}"} if key else {}

    async def status(self) -> ProviderStatus:
        loop = asyncio.get_running_loop()
        t0 = loop.time()
        name, url = self.config.name, self.config.base_url

        def down(state: ProviderState, key: str) -> ProviderStatus:
            return ProviderStatus(provider=name, url=url, state=state, message_key=key)

        try:
            resp = await self._client.get("/models", headers=self._headers())
        except httpx.HTTPError:
            return down(ProviderState.UNREACHABLE, "provider.unreachable")
        if resp.status_code in (401, 403):
            return down(ProviderState.ERROR, "provider.bad_key")
        if resp.status_code >= 400:
            return down(ProviderState.ERROR, "provider.bad_response")
        return ProviderStatus(
            provider=name,
            url=url,
            state=ProviderState.ONLINE,
            latency_ms=round((loop.time() - t0) * 1000),
        )

    async def remote_models(self) -> list[str]:
        try:
            resp = await self._client.get("/models", headers=self._headers())
            resp.raise_for_status()
            data = resp.json().get("data", [])
        except (httpx.HTTPError, ValueError):
            return []
        return sorted(str(m.get("id", "")).removeprefix("models/") for m in data if m.get("id"))

    async def chat_stream(
        self,
        model: str,
        turns: list[ChatTurn],
        *,
        timeout_s: float,
        first_timeout_s: float | None = None,
        num_predict: int | None = None,
        **_ollama_only: Any,  # num_ctx, num_gpu, num_thread, keep_alive, think: local options
    ) -> AsyncIterator[ChatChunk]:
        body: dict[str, Any] = {
            "model": model,
            "messages": [t.model_dump() for t in turns],
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        if num_predict is not None:
            body["max_tokens"] = num_predict
        first_wait = max(timeout_s, first_timeout_s or 0.0)
        prompt_tokens = output_tokens = None
        try:
            async with self._client.stream(
                "POST",
                "/chat/completions",
                json=body,
                headers=self._headers(),
                timeout=httpx.Timeout(first_wait, connect=10.0),
            ) as response:
                if response.status_code >= 400:
                    detail = (await response.aread()).decode("utf-8", "replace")[:300]
                    key = {
                        401: "provider.bad_key",
                        403: "provider.bad_key",
                        404: "provider.model_not_found",
                        429: "provider.rate_limited",
                    }.get(response.status_code, "provider.bad_response")
                    raise ProviderError(key, detail)
                lines = response.aiter_lines()
                started = False
                while True:
                    try:
                        if started:
                            line = await asyncio.wait_for(anext(lines), timeout_s)
                        else:
                            line = await anext(lines)
                    except StopAsyncIteration:
                        break
                    except TimeoutError as exc:
                        raise ProviderError("provider.timeout") from exc
                    if not line.startswith("data:"):
                        continue
                    payload = line[5:].strip()
                    if payload == "[DONE]":
                        break
                    started = True
                    try:
                        data = json.loads(payload)
                    except ValueError as exc:
                        raise ProviderError("provider.bad_response", payload[:200]) from exc
                    usage = data.get("usage") or {}
                    prompt_tokens = usage.get("prompt_tokens", prompt_tokens)
                    output_tokens = usage.get("completion_tokens", output_tokens)
                    for choice in data.get("choices") or []:
                        delta = (choice.get("delta") or {}).get("content")
                        if delta:
                            yield ChatChunk(delta=delta)
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            raise ProviderError("provider.unreachable") from exc
        except httpx.TimeoutException as exc:
            raise ProviderError("provider.timeout") from exc
        except httpx.HTTPError as exc:
            raise ProviderError("provider.bad_response", str(exc)) from exc
        yield ChatChunk(done=True, prompt_tokens=prompt_tokens, output_tokens=output_tokens)


class ModelRouter:
    """``<provider>:<model>`` → that external provider; anything else → Ollama."""

    def __init__(self, ollama: OllamaClient) -> None:
        self.ollama = ollama
        self.external: dict[str, OpenAICompatClient] = {}

    def resolve(self, model: str) -> tuple[OllamaClient | OpenAICompatClient, str]:
        prefix, sep, rest = model.partition(":")
        if sep and prefix in self.external:
            return self.external[prefix], rest
        return self.ollama, model

    def chat_stream(self, model: str, turns: list[ChatTurn], **kw: Any) -> AsyncIterator[ChatChunk]:
        client, name = self.resolve(model)
        return client.chat_stream(name, turns, **kw)

    def models(self) -> list[ModelInfo]:
        return [
            ModelInfo(name=f"{name}:{m}", size_bytes=0, family=f"{name} (extern)")
            for name, client in sorted(self.external.items())
            for m in client.config.models
        ]
