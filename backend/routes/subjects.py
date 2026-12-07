"""Subject management endpoints for the authenticated student."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import AuthenticatedUser, get_current_user
from core.database import get_user_db
from core.records import execute_returning


router = APIRouter(prefix="/subjects", tags=["subjects"])
UserSession = Annotated[AsyncSession, Depends(get_user_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]


class SubjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=20_000)
    color: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value


class SubjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=20_000)
    color: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")

    @field_validator("name", mode="before")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Name cannot be null")
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value


class SubjectResponse(BaseModel):
    id: UUID
    user_id: UUID
    name: str
    description: str | None
    color: str | None
    created_at: datetime
    updated_at: datetime


@router.get("", response_model=list[SubjectResponse])
async def list_subjects(
    user: CurrentUser,
    session: UserSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    result = await session.execute(
        text(
            """SELECT id, user_id, name, description, color, created_at, updated_at
               FROM public.subjects WHERE user_id = :user_id
               ORDER BY created_at DESC, id LIMIT :limit OFFSET :offset"""
        ),
        {"user_id": str(user.id), "limit": limit, "offset": offset},
    )
    return [SubjectResponse.model_validate(dict(row)) for row in result.mappings().all()]


@router.post("", response_model=SubjectResponse, status_code=status.HTTP_201_CREATED)
async def create_subject(payload: SubjectInput, user: CurrentUser, session: UserSession):
    rows = await execute_returning(
        session,
        """INSERT INTO public.subjects (user_id, name, description, color)
           VALUES (:user_id, :name, :description, :color)
           RETURNING id, user_id, name, description, color, created_at, updated_at""",
        {"user_id": str(user.id), **payload.model_dump()},
    )
    return SubjectResponse.model_validate(rows[0])


@router.get("/{subject_id}", response_model=SubjectResponse)
async def get_subject(subject_id: UUID, user: CurrentUser, session: UserSession):
    result = await session.execute(
        text(
            """SELECT id, user_id, name, description, color, created_at, updated_at
               FROM public.subjects WHERE id = :id AND user_id = :user_id"""
        ),
        {"id": str(subject_id), "user_id": str(user.id)},
    )
    row = result.mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Subject not found")
    return SubjectResponse.model_validate(dict(row))


@router.patch("/{subject_id}", response_model=SubjectResponse)
async def update_subject(
    subject_id: UUID, payload: SubjectUpdate, user: CurrentUser, session: UserSession
):
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        return await get_subject(subject_id, user, session)
    assignments = ", ".join(f"{key} = :{key}" for key in changes)
    rows = await execute_returning(
        session,
        f"""UPDATE public.subjects SET {assignments}
            WHERE id = :id AND user_id = :user_id
            RETURNING id, user_id, name, description, color, created_at, updated_at""",
        {**changes, "id": str(subject_id), "user_id": str(user.id)},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Subject not found")
    return SubjectResponse.model_validate(rows[0])


@router.delete("/{subject_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_subject(subject_id: UUID, user: CurrentUser, session: UserSession):
    rows = await execute_returning(
        session,
        """DELETE FROM public.subjects WHERE id = :id AND user_id = :user_id
           RETURNING id""",
        {"id": str(subject_id), "user_id": str(user.id)},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Subject not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
