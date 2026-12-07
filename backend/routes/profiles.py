"""Authenticated profile read and update endpoints."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, HttpUrl
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import AuthenticatedUser, get_current_user
from core.database import get_user_db


router = APIRouter(prefix="/profiles", tags=["profiles"])


class ProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    display_name: str | None
    avatar_url: str | None
    created_at: datetime
    updated_at: datetime


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(default=None, max_length=120)
    avatar_url: HttpUrl | None = None


UserSession = Annotated[AsyncSession, Depends(get_user_db)]
@router.get("/me", response_model=ProfileResponse)
async def get_my_profile(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    session: UserSession,
) -> ProfileResponse:
    result = await session.execute(
        text(
            """SELECT id, display_name, avatar_url, created_at, updated_at
               FROM public.profiles WHERE id = :user_id"""
        ),
        {"user_id": str(user.id)},
    )
    row = result.mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Profile not found")
    return ProfileResponse.model_validate(dict(row))


@router.patch("/me", response_model=ProfileResponse)
async def update_my_profile(
    payload: ProfileUpdate,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    session: UserSession,
) -> ProfileResponse:
    changes = payload.model_dump(exclude_unset=True)
    if "display_name" in changes and changes["display_name"] is not None:
        changes["display_name"] = changes["display_name"].strip() or None
    if "avatar_url" in changes and changes["avatar_url"] is not None:
        changes["avatar_url"] = str(changes["avatar_url"])

    if changes:
        assignments = ", ".join(f"{column} = :{column}" for column in changes)
        result = await session.execute(
            text(
                f"""UPDATE public.profiles SET {assignments}
                    WHERE id = :user_id
                    RETURNING id, display_name, avatar_url, created_at, updated_at"""
            ),
            {**changes, "user_id": str(user.id)},
        )
    else:
        result = await session.execute(
            text(
                """SELECT id, display_name, avatar_url, created_at, updated_at
                   FROM public.profiles WHERE id = :user_id"""
            ),
            {"user_id": str(user.id)},
        )

    row = result.mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Profile not found")
    return ProfileResponse.model_validate(dict(row))
