"""Adapter for the local Ollama server (SRS table 2.3, RF31).

Only the operations SPIA needs are used: version (health) and the list of installed models.
Errors are converted into a provider status instead of exceptions, so the UI can always
show the provider state without freezing (RNF08).
"""

from __future__ import annotations

import asyncio
import json
import re
import time
from collections.abc import AsyncIterator
from datetime import datetime
from enum import StrEnum
from typing import Literal

import httpx
from pydantic import BaseModel, Field


class ProviderState(StrEnum):
    ONLINE = "online"
    UNREACHABLE = "unreachable"
    ERROR = "error"


class ProviderStatus(BaseModel):
    provider: str = "ollama"
    url: str
    state: ProviderState
    version: str | None = None
    message_key: str | None = Field(
        default=None, description="i18n key describing the problem, if any"
    )
    latency_ms: int | None = None


class ModelInfo(BaseModel):
    name: str
    size_bytes: int
    modified_at: datetime | None = None
    family: str | None = None
    parameter_size: str | None = None
    quantization: str | None = None


class ModelList(BaseModel):
    status: ProviderStatus
    models: list[ModelInfo]


class LoadedModel(BaseModel):
    """A model Ollama holds in memory right now (``/api/ps``)."""

    name: str
    size_bytes: int
    vram_bytes: int  # part placed on the GPU; on an integrated GPU this is still system RAM
    context_length: int | None = None
    expires_at: datetime | None = None  # when Ollama unloads it if no request arrives


class ChatTurn(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str


class ChatChunk(BaseModel):
    """One streamed piece of an answer; the last chunk has ``done=True`` and the counters."""

    delta: str = ""
    done: bool = False
    prompt_tokens: int | None = None
    output_tokens: int | None = None
    total_duration_ms: int | None = None


class PullProgress(BaseModel):
    """One progress line of a model download (``status`` is Ollama's own text)."""

    status: str
    completed: int | None = None
    total: int | None = None


class ProviderError(Exception):
    """A provider failure, identified by an i18n key the UI can show (RF44, RNF08)."""

    def __init__(self, key: str, detail: str = "") -> None:
        super().__init__(f"{key}: {detail}" if detail else key)
        self.key = key
        self.detail = detail


class OllamaClient:
    def __init__(
        self,
        base_url: str,
        timeout_s: float = 5.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._client = httpx.AsyncClient(
            base_url=self._base_url, timeout=timeout_s, transport=transport
        )

    @property
    def base_url(self) -> str:
        return self._base_url

    async def aclose(self) -> None:
        await self._client.aclose()

    async def status(self) -> ProviderStatus:
        started = time.perf_counter()
        try:
            response = await self._client.get("/api/version")
            response.raise_for_status()
            version = str(response.json().get("version", "")) or None
        except (httpx.ConnectError, httpx.ConnectTimeout):
            return self._down(ProviderState.UNREACHABLE, "provider.unreachable")
        except httpx.TimeoutException:
            return self._down(ProviderState.UNREACHABLE, "provider.timeout")
        except (httpx.HTTPError, ValueError):
            return self._down(ProviderState.ERROR, "provider.bad_response")
        elapsed = int((time.perf_counter() - started) * 1000)
        return ProviderStatus(
            url=self._base_url, state=ProviderState.ONLINE, version=version, latency_ms=elapsed
        )

    async def list_models(self) -> ModelList:
        status = await self.status()
        if status.state is not ProviderState.ONLINE:
            return ModelList(status=status, models=[])
        try:
            response = await self._client.get("/api/tags")
            response.raise_for_status()
            payload = response.json()
        except (httpx.HTTPError, ValueError):
            return ModelList(
                status=self._down(ProviderState.ERROR, "provider.bad_response"), models=[]
            )
        models = [self._parse_model(item) for item in payload.get("models", [])]
        models.sort(key=lambda m: m.name)
        return ModelList(status=status, models=models)

    async def chat_stream(
        self,
        model: str,
        turns: list[ChatTurn],
        *,
        num_ctx: int,
        think: bool,
        timeout_s: float,
        num_gpu: int | None = None,
        num_thread: int | None = None,
        keep_alive: str | None = None,
        first_timeout_s: float | None = None,
        num_predict: int | None = None,
    ) -> AsyncIterator[ChatChunk]:
        """Stream an answer from ``POST /api/chat`` (NDJSON, one JSON object per line).

        ``timeout_s`` is the longest silence tolerated between two chunks, so a slow model
        that keeps producing tokens is never cut off, while a stuck one fails (RF44).
        ``first_timeout_s`` is the wait for the FIRST chunk: before it, the model reads the
        whole prompt (and may be loading), which for a long document on the CPU takes
        minutes, so it must grow with the prompt instead of being the 60 s silence limit.
        """
        body = {
            "model": model,
            "messages": [t.model_dump() for t in turns],
            "stream": True,
            "think": think,
            "options": {"num_ctx": num_ctx}
            | ({} if num_gpu is None else {"num_gpu": num_gpu})
            | ({} if num_thread is None else {"num_thread": num_thread})
            | ({} if num_predict is None else {"num_predict": num_predict}),
        }
        if keep_alive is not None:
            body["keep_alive"] = keep_alive  # how long the model stays in RAM after a reply
        first_wait = max(timeout_s, first_timeout_s or 0.0)
        timeout = httpx.Timeout(first_wait, connect=5.0)
        try:
            async with self._client.stream(
                "POST", "/api/chat", json=body, timeout=timeout
            ) as response:
                if response.status_code >= 400:
                    detail = (await response.aread()).decode("utf-8", "replace")[:300]
                    key = (
                        "provider.model_not_found"
                        if response.status_code == 404
                        else "provider.bad_response"
                    )
                    raise ProviderError(key, detail)
                lines = response.aiter_lines()
                started = False
                while True:
                    try:
                        if started:  # between chunks: the short silence limit applies
                            line = await asyncio.wait_for(anext(lines), timeout_s)
                        else:
                            line = await anext(lines)
                    except StopAsyncIteration:
                        break
                    except TimeoutError as exc:
                        raise ProviderError("provider.timeout") from exc
                    if line.strip():
                        started = True
                        yield _parse_chunk(line)
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            raise ProviderError("provider.unreachable") from exc
        except httpx.TimeoutException as exc:
            raise ProviderError("provider.timeout") from exc
        except httpx.HTTPError as exc:
            raise ProviderError("provider.bad_response", str(exc)) from exc

    async def running(self) -> list[LoadedModel]:
        """Models currently loaded in memory (``GET /api/ps``); empty when Ollama is down."""
        try:
            response = await self._client.get("/api/ps")
            response.raise_for_status()
            items = response.json().get("models", [])
        except (httpx.HTTPError, ValueError, AttributeError):
            return []
        loaded: list[LoadedModel] = []
        for item in items if isinstance(items, list) else []:
            if not isinstance(item, dict):
                continue
            size, vram = item.get("size", 0), item.get("size_vram", 0)
            loaded.append(
                LoadedModel(
                    name=str(item.get("name") or item.get("model") or "?"),
                    size_bytes=int(size) if isinstance(size, int | float) else 0,
                    vram_bytes=int(vram) if isinstance(vram, int | float) else 0,
                    context_length=_opt_int(item.get("context_length")),
                    expires_at=_parse_time(item.get("expires_at")),
                )
            )
        return loaded

    async def pull_stream(
        self, model: str, silence_s: float = 120.0
    ) -> AsyncIterator[PullProgress]:
        """Download a model (``POST /api/pull``, NDJSON progress) for the first-run guide.

        ``silence_s`` is the longest wait between two progress lines: a download can take
        many minutes, but Ollama reports progress continuously, so silence means a problem.
        """
        timeout = httpx.Timeout(silence_s, connect=5.0)
        try:
            async with self._client.stream(
                "POST", "/api/pull", json={"model": model, "stream": True}, timeout=timeout
            ) as response:
                if response.status_code >= 400:
                    detail = (await response.aread()).decode("utf-8", "replace")[:300]
                    raise ProviderError("provider.pull_failed", detail)
                async for line in response.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        data = json.loads(line)
                    except ValueError as exc:
                        raise ProviderError("provider.bad_response", line[:200]) from exc
                    if not isinstance(data, dict):
                        continue
                    if data.get("error"):
                        raise ProviderError("provider.pull_failed", str(data["error"])[:300])
                    yield PullProgress(
                        status=str(data.get("status", ""))[:100],
                        completed=_opt_int(data.get("completed")),
                        total=_opt_int(data.get("total")),
                    )
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            raise ProviderError("provider.unreachable") from exc
        except httpx.TimeoutException as exc:
            raise ProviderError("provider.timeout") from exc
        except httpx.HTTPError as exc:
            raise ProviderError("provider.bad_response", str(exc)) from exc

    def _down(self, state: ProviderState, key: str) -> ProviderStatus:
        return ProviderStatus(url=self._base_url, state=state, message_key=key)

    @staticmethod
    def _parse_model(item: dict[str, object]) -> ModelInfo:
        details = item.get("details")
        details = details if isinstance(details, dict) else {}
        modified = item.get("modified_at")
        size = item.get("size", 0)
        return ModelInfo(
            name=str(item.get("name") or item.get("model") or "?"),
            size_bytes=int(size) if isinstance(size, int | float) else 0,
            modified_at=_parse_time(modified),
            family=_opt_str(details.get("family")),
            parameter_size=_opt_str(details.get("parameter_size")),
            quantization=_opt_str(details.get("quantization_level")),
        )


def _parse_chunk(line: str) -> ChatChunk:
    try:
        data = json.loads(line)
    except ValueError as exc:
        raise ProviderError("provider.bad_response", line[:200]) from exc
    if not isinstance(data, dict):
        raise ProviderError("provider.bad_response", line[:200])
    if "error" in data:
        raise ProviderError("provider.bad_response", str(data["error"])[:300])
    msg = data.get("message")
    delta = msg.get("content", "") if isinstance(msg, dict) else ""
    done = bool(data.get("done", False))
    if not done:
        return ChatChunk(delta=str(delta))
    total = data.get("total_duration")
    return ChatChunk(
        delta=str(delta),
        done=True,
        prompt_tokens=_opt_int(data.get("prompt_eval_count")),
        output_tokens=_opt_int(data.get("eval_count")),
        total_duration_ms=int(total) // 1_000_000 if isinstance(total, int) else None,
    )


def _opt_int(value: object) -> int | None:
    return int(value) if isinstance(value, int) else None


def _opt_str(value: object) -> str | None:
    return str(value) if value else None


_FRACTION = re.compile(r"(\.\d{6})\d+")


def _parse_time(value: object) -> datetime | None:
    """Ollama returns RFC 3339 times with nanoseconds; Python accepts at most microseconds."""
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(_FRACTION.sub(r"\1", value))
    except ValueError:
        return None
