"""The Investment mix group a person chose for each holding (Portfolio page pie chart)."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, field_validator

from stockbuddy.net_worth import _token, _user

router = APIRouter()

_TICKER = re.compile(r"^[A-Z0-9.^=-]{1,15}$")
MixGroup = Literal["large_cap", "small_cap", "international", "stocks", "bonds", "other"]


class MixGroups(BaseModel):
    groups: dict[str, MixGroup] = Field(default_factory=dict, max_length=500)

    @field_validator("groups", mode="before")
    @classmethod
    def symbols(cls, value: Any) -> Any:
        if not isinstance(value, dict):
            return value
        tidy: dict[str, Any] = {}
        for ticker, group in value.items():
            symbol = str(ticker).strip().upper()
            if not _TICKER.match(symbol):
                raise ValueError(f"{ticker!r} is not a market symbol")
            tidy[symbol] = group
        return tidy


@router.get("/api/mix-groups")
async def get_mix_groups(
    request: Request,
    token: Annotated[str, Depends(_token)],
    _user_id: Annotated[UUID, Depends(_user)],
) -> dict[str, Any]:
    rows = await request.app.state.repository.db.rest(
        "GET", "holding_mix_groups", token=token, params={"select": "groups", "limit": "1"}
    )
    return {"groups": (rows[0].get("groups") if rows else None) or {}}


@router.put("/api/mix-groups")
async def save_mix_groups(
    body: MixGroups,
    request: Request,
    token: Annotated[str, Depends(_token)],
    user_id: Annotated[UUID, Depends(_user)],
) -> dict[str, Any]:
    await request.app.state.repository.db.rest(
        "POST",
        "holding_mix_groups",
        token=token,
        params={"on_conflict": "user_id"},
        json={
            "user_id": str(user_id),
            "groups": body.groups,
            "updated_at": datetime.now(UTC).isoformat(),
        },
        prefer="resolution=merge-duplicates,return=minimal",
    )
    return {"groups": body.groups}
