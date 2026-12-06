"""Model provider routes (RF31): provider status and installed local models."""

from __future__ import annotations

from fastapi import APIRouter, Request

from spia_app.adapters.ollama import ModelList, OllamaClient, ProviderStatus
from spia_app.security import UiAuth

router = APIRouter(prefix="/models", tags=["models"])


def _ollama(request: Request) -> OllamaClient:
    client: OllamaClient = request.app.state.ollama
    return client


@router.get("/providers")
async def providers(request: Request, _: UiAuth) -> list[ProviderStatus]:
    return [await _ollama(request).status()]


@router.get("")
async def models(request: Request, _: UiAuth) -> ModelList:
    """Local Ollama models, then the models of external providers (``name:model``, RF32)."""
    local = await _ollama(request).list_models()
    external = request.app.state.providers.router.models()
    return local.model_copy(update={"models": [*local.models, *external]})
