"""Adapter for the local Ollama server (SRS table 2.3, RF31).

Only the operations SPIA needs are used: version (health) and the list of installed models.
Errors are converted into a provider status instead of exceptions, so the UI can always
show the provider state without freezing (RNF08).
"""

from __future__ import annotations

import re
import time
from datetime import datetime
from enum import StrEnum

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
