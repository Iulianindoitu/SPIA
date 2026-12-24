"""External providers (UI token): list, add with API key, test, remove (RF32, RF33)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field, ValidationError

from spia_app.adapters.ollama import ProviderStatus
from spia_app.adapters.openai_compat import ProviderConfig
from spia_app.security import UiAuth
from spia_app.services.providers import ProviderRegistry, ProviderView

router = APIRouter(prefix="/providers/external", tags=["providers"])


class NewProvider(BaseModel):
    name: str
    base_url: str
    api_key: str | None = Field(default=None, max_length=500)
    models: list[str] = Field(default_factory=list, max_length=50)


def _reg(request: Request) -> ProviderRegistry:
    reg: ProviderRegistry = request.app.state.providers
    return reg


@router.get("")
def list_providers(request: Request, _: UiAuth) -> list[ProviderView]:
    return _reg(request).views()


@router.post("")
async def add_provider(request: Request, body: NewProvider, _: UiAuth) -> ProviderStatus:
    try:
        config = ProviderConfig(name=body.name, base_url=body.base_url, models=body.models)
    except ValidationError as exc:
        msg = str(exc.errors()[0]["msg"]).removeprefix("Value error, ")
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=msg) from exc
    result = await _reg(request).add(config, body.api_key)
    await request.app.state.audit.append_async(
        run_id=None,
        stage="admin",
        type="provider_added",
        payload={"name": config.name, "base_url": config.base_url, "has_key": bool(body.api_key)},
    )
    return result


@router.post("/{name}/test")
async def test_provider(request: Request, name: str, _: UiAuth) -> ProviderStatus:
    result = await _reg(request).status(name)
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="provider.not_found")
    return result


@router.delete("/{name}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_provider(request: Request, name: str, _: UiAuth) -> None:
    if not await _reg(request).remove(name):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="provider.not_found")
    await request.app.state.audit.append_async(
        run_id=None, stage="admin", type="provider_removed", payload={"name": name}
    )
