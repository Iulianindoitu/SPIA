"""External providers registered by the user (RF32, RF33): saved without secrets, keys in
the key store (RNF12), plugged into the model router used by the chat."""

from __future__ import annotations

import json
from pathlib import Path

import httpx
from pydantic import BaseModel

from spia_app.adapters.ollama import ProviderStatus
from spia_app.adapters.openai_compat import (
    KeyStore,
    ModelRouter,
    OpenAICompatClient,
    ProviderConfig,
)


class ProviderView(BaseModel):
    name: str
    base_url: str
    models: list[str]
    has_key: bool


class ProviderRegistry:
    def __init__(
        self,
        data_dir: Path,
        router: ModelRouter,
        keys: KeyStore,
        timeout_s: float = 10.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._file = data_dir / "providers.json"
        self.router = router
        self.keys = keys
        self._timeout = timeout_s
        self._transport = transport
        for config in self._load():
            self._plug(config)

    def _load(self) -> list[ProviderConfig]:
        try:
            raw = json.loads(self._file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        out = []
        for item in raw if isinstance(raw, list) else []:
            try:
                out.append(ProviderConfig.model_validate(item))
            except ValueError:
                continue  # a hand-edited entry that is no longer valid is skipped
        return out

    def _save(self) -> None:
        self._file.parent.mkdir(parents=True, exist_ok=True)
        data = [c.config.model_dump() for c in self.router.external.values()]
        self._file.write_text(json.dumps(data, indent=1), encoding="utf-8")

    def _plug(self, config: ProviderConfig) -> None:
        name = config.name
        self.router.external[name] = OpenAICompatClient(
            config, lambda: self.keys.get(name), self._timeout, self._transport
        )

    def views(self) -> list[ProviderView]:
        return [
            ProviderView(
                name=c.config.name,
                base_url=c.config.base_url,
                models=c.config.models,
                has_key=bool(self.keys.get(c.config.name)),
            )
            for c in self.router.external.values()
        ]

    async def add(self, config: ProviderConfig, api_key: str | None) -> ProviderStatus:
        old = self.router.external.pop(config.name, None)
        if old is not None:
            await old.aclose()
        if api_key:
            self.keys.set(config.name, api_key)
        self._plug(config)
        client = self.router.external[config.name]
        if not config.models:
            config.models = (await client.remote_models())[:50]
        self._save()
        return await client.status()

    async def remove(self, name: str) -> bool:
        client = self.router.external.pop(name, None)
        if client is None:
            return False
        await client.aclose()
        self.keys.delete(name)
        self._save()
        return True

    async def status(self, name: str) -> ProviderStatus | None:
        client = self.router.external.get(name)
        return await client.status() if client else None

    async def aclose(self) -> None:
        for client in self.router.external.values():
            await client.aclose()
