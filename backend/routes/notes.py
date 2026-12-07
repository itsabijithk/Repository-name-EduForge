"""Study note management endpoints for the authenticated student."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import AuthenticatedUser, get_current_user
from core.database import get_user_db
from core.records import execute_returning, require_owned_subject


router = APIRouter(prefix="/notes", tags=["notes"])
UserSession = Annotated[AsyncSession, Depends(get_user_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]
Tag = Annotated[str, Field(min_length=1, max_length=50)]


class NoteCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    content: str = Field(default="", max_length=200_000)
    subject_id: UUID | None = None
    tags: list[Tag] = Field(default_factory=list, max_length=50)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Title cannot be blank")
        return value

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, values: list[str]) -> list[str]:
        cleaned = [value.strip() for value in values]
        if any(not value for value in cleaned):
            raise ValueError("Tags cannot be blank")
        return cleaned


class NoteUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = Field(default=None, max_length=200_000)
    subject_id: UUID | None = None
    tags: list[Tag] | None = Field(default=None, max_length=50)

    @field_validator("title", "content", "tags", mode="before")
    @classmethod
    def reject_null_for_required_fields(cls, value):
        if value is None:
            raise ValueError("This field cannot be null")
        return value

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        if value is None:
            return value
        value = value.strip()
        if not value:
            raise ValueError("Title cannot be blank")
        return value

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, values: list[str] | None) -> list[str] | None:
        if values is None:
            return values
        cleaned = [value.strip() for value in values]
        if any(not value for value in cleaned):
            raise ValueError("Tags cannot be blank")
        return cleaned


class NoteResponse(BaseModel):
    id: UUID
    user_id: UUID
    subject_id: UUID | None
    title: str
    content: str
    tags: list[str]
    created_at: datetime
    updated_at: datetime


_COLUMNS = "id, user_id, subject_id, title, content, tags, created_at, updated_at"


@router.get("", response_model=list[NoteResponse])
async def list_notes(
    user: CurrentUser,
    session: UserSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    result = await session.execute(
        text(
            f"""SELECT {_COLUMNS} FROM public.notes
                WHERE user_id = :user_id
                ORDER BY updated_at DESC, id LIMIT :limit OFFSET :offset"""
        ),
        {"user_id": str(user.id), "limit": limit, "offset": offset},
    )
    return [NoteResponse.model_validate(dict(row)) for row in result.mappings().all()]


@router.post("", response_model=NoteResponse, status_code=status.HTTP_201_CREATED)
async def create_note(payload: NoteCreate, user: CurrentUser, session: UserSession):
    data = payload.model_dump()
    await require_owned_subject(session, user.id, data["subject_id"])
    rows = await execute_returning(
        session,
        f"""INSERT INTO public.notes (user_id, subject_id, title, content, tags)
            VALUES (:user_id, :subject_id, :title, :content, :tags)
            RETURNING {_COLUMNS}""",
        {"user_id": str(user.id), **data},
    )
    return NoteResponse.model_validate(rows[0])


@router.get("/{note_id}", response_model=NoteResponse)
async def get_note(note_id: UUID, user: CurrentUser, session: UserSession):
    result = await session.execute(
        text(f"SELECT {_COLUMNS} FROM public.notes WHERE id = :id AND user_id = :user_id"),
        {"id": str(note_id), "user_id": str(user.id)},
    )
    row = result.mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Note not found")
    return NoteResponse.model_validate(dict(row))


@router.patch("/{note_id}", response_model=NoteResponse)
async def update_note(
    note_id: UUID, payload: NoteUpdate, user: CurrentUser, session: UserSession
):
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        return await get_note(note_id, user, session)
    if "subject_id" in changes:
        await require_owned_subject(session, user.id, changes["subject_id"])
    assignments = ", ".join(f"{key} = :{key}" for key in changes)
    rows = await execute_returning(
        session,
        f"""UPDATE public.notes SET {assignments}
            WHERE id = :id AND user_id = :user_id
            RETURNING {_COLUMNS}""",
        {**changes, "id": str(note_id), "user_id": str(user.id)},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Note not found")
    return NoteResponse.model_validate(rows[0])


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_note(note_id: UUID, user: CurrentUser, session: UserSession):
    rows = await execute_returning(
        session,
        "DELETE FROM public.notes WHERE id = :id AND user_id = :user_id RETURNING id",
        {"id": str(note_id), "user_id": str(user.id)},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Note not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
