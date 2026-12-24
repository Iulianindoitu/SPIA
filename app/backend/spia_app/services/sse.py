"""Server-Sent Events frames, as src/lib/sse.ts reads them."""

from __future__ import annotations

import json

from pydantic import BaseModel


def sse(event: str, data: BaseModel | dict[str, object]) -> str:
    payload = data.model_dump_json() if isinstance(data, BaseModel) else json.dumps(data)
    return f"event: {event}\ndata: {payload}\n\n"


def wrap(message: BaseModel | None) -> dict[str, object]:
    """Message events always carry the message under the ``message`` key."""
    return {"message": message.model_dump() if message is not None else None}
