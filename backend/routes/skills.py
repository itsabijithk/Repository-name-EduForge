"""Skill catalog and append-only progress history endpoints."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import AuthenticatedUser, get_current_user
from core.database import get_user_db
from core.records import execute_returning


router = APIRouter(prefix="/skills", tags=["skills"])
UserSession = Annotated[AsyncSession, Depends(get_user_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]


class SkillCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    category: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=20_000)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value


class SkillUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    category: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=20_000)

    @field_validator("name", mode="before")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Name cannot be null")
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value


class SkillResponse(BaseModel):
    id: UUID
    user_id: UUID
    name: str
    category: str | None
    description: str | None
    created_at: datetime
    updated_at: datetime


class SkillProgressCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    level: Decimal = Field(ge=0, le=100, max_digits=5, decimal_places=2)
    note: str | None = Field(default=None, max_length=10_000)


class SkillProgressResponse(BaseModel):
    id: UUID
    user_id: UUID
    skill_id: UUID
    level: Decimal
    note: str | None
    recorded_at: datetime


_SKILL_COLUMNS = "id, user_id, name, category, description, created_at, updated_at"
_PROGRESS_COLUMNS = "id, user_id, skill_id, level, note, recorded_at"


@router.get("", response_model=list[SkillResponse])
async def list_skills(
    user: CurrentUser,
    session: UserSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    result = await session.execute(
        text(
            f"""SELECT {_SKILL_COLUMNS} FROM public.skills
                WHERE user_id = :user_id ORDER BY created_at DESC, id
                LIMIT :limit OFFSET :offset"""
        ),
        {"user_id": str(user.id), "limit": limit, "offset": offset},
    )
    return [SkillResponse.model_validate(dict(row)) for row in result.mappings().all()]


@router.post("", response_model=SkillResponse, status_code=status.HTTP_201_CREATED)
async def create_skill(payload: SkillCreate, user: CurrentUser, session: UserSession):
    rows = await execute_returning(
        session,
        f"""INSERT INTO public.skills (user_id, name, category, description)
            VALUES (:user_id, :name, :category, :description)
            RETURNING {_SKILL_COLUMNS}""",
        {"user_id": str(user.id), **payload.model_dump()},
    )
    return SkillResponse.model_validate(rows[0])


@router.get("/{skill_id}", response_model=SkillResponse)
async def get_skill(skill_id: UUID, user: CurrentUser, session: UserSession):
    result = await session.execute(
        text(
            f"""SELECT {_SKILL_COLUMNS} FROM public.skills
                WHERE id = :id AND user_id = :user_id"""
        ),
        {"id": str(skill_id), "user_id": str(user.id)},
    )
    row = result.mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Skill not found")
    return SkillResponse.model_validate(dict(row))


@router.patch("/{skill_id}", response_model=SkillResponse)
async def update_skill(
    skill_id: UUID, payload: SkillUpdate, user: CurrentUser, session: UserSession
):
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        return await get_skill(skill_id, user, session)
    assignments = ", ".join(f"{key} = :{key}" for key in changes)
    rows = await execute_returning(
        session,
        f"""UPDATE public.skills SET {assignments}
            WHERE id = :id AND user_id = :user_id
            RETURNING {_SKILL_COLUMNS}""",
        {**changes, "id": str(skill_id), "user_id": str(user.id)},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Skill not found")
    return SkillResponse.model_validate(rows[0])


@router.delete("/{skill_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_skill(skill_id: UUID, user: CurrentUser, session: UserSession):
    rows = await execute_returning(
        session,
        "DELETE FROM public.skills WHERE id = :id AND user_id = :user_id RETURNING id",
        {"id": str(skill_id), "user_id": str(user.id)},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Skill not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{skill_id}/progress", response_model=list[SkillProgressResponse])
async def list_skill_progress(
    skill_id: UUID,
    user: CurrentUser,
    session: UserSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    exists = await session.execute(
        text("SELECT id FROM public.skills WHERE id = :id AND user_id = :user_id"),
        {"id": str(skill_id), "user_id": str(user.id)},
    )
    if exists.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Skill not found")
    result = await session.execute(
        text(
            f"""SELECT {_PROGRESS_COLUMNS} FROM public.skill_progress
                WHERE skill_id = :skill_id AND user_id = :user_id
                ORDER BY recorded_at DESC, id LIMIT :limit OFFSET :offset"""
        ),
        {
            "skill_id": str(skill_id),
            "user_id": str(user.id),
            "limit": limit,
            "offset": offset,
        },
    )
    return [
        SkillProgressResponse.model_validate(dict(row))
        for row in result.mappings().all()
    ]


@router.post(
    "/{skill_id}/progress",
    response_model=SkillProgressResponse,
    status_code=status.HTTP_201_CREATED,
)
async def record_skill_progress(
    skill_id: UUID,
    payload: SkillProgressCreate,
    user: CurrentUser,
    session: UserSession,
):
    # The skill lookup scopes access and avoids revealing another student's skill.
    exists = await session.execute(
        text("SELECT id FROM public.skills WHERE id = :id AND user_id = :user_id"),
        {"id": str(skill_id), "user_id": str(user.id)},
    )
    if exists.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Skill not found")
    rows = await execute_returning(
        session,
        f"""INSERT INTO public.skill_progress (user_id, skill_id, level, note)
            VALUES (:user_id, :skill_id, :level, :note)
            RETURNING {_PROGRESS_COLUMNS}""",
        {"user_id": str(user.id), "skill_id": str(skill_id), **payload.model_dump()},
    )
    return SkillProgressResponse.model_validate(rows[0])
