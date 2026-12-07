"""Assignment management endpoints for the authenticated student."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import AuthenticatedUser, get_current_user
from core.database import get_user_db
from core.records import execute_returning, require_owned_subject


router = APIRouter(prefix="/assignments", tags=["assignments"])
UserSession = Annotated[AsyncSession, Depends(get_user_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]
AssignmentStatus = Literal["pending", "in_progress", "completed"]
AssignmentPriority = Literal["low", "medium", "high"]


class AssignmentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=20_000)
    subject_id: UUID | None = None
    due_at: datetime | None = None
    status: AssignmentStatus = "pending"
    priority: AssignmentPriority = "medium"

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Title cannot be blank")
        return value

    @field_validator("due_at")
    @classmethod
    def require_timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("due_at must include a timezone")
        return value


class AssignmentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=20_000)
    subject_id: UUID | None = None
    due_at: datetime | None = None
    status: AssignmentStatus | None = None
    priority: AssignmentPriority | None = None

    @field_validator("title", mode="before")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("Title cannot be null")
        value = value.strip()
        if not value:
            raise ValueError("Title cannot be blank")
        return value

    @field_validator("status", "priority", mode="before")
    @classmethod
    def reject_null_enums(cls, value):
        if value is None:
            raise ValueError("This field cannot be null")
        return value

    @field_validator("due_at")
    @classmethod
    def require_timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("due_at must include a timezone")
        return value


class AssignmentResponse(BaseModel):
    id: UUID
    user_id: UUID
    subject_id: UUID | None
    title: str
    description: str | None
    due_at: datetime | None
    status: AssignmentStatus
    priority: AssignmentPriority
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime


_COLUMNS = """id, user_id, subject_id, title, description, due_at, status,
               priority, completed_at, created_at, updated_at"""


@router.get("", response_model=list[AssignmentResponse])
async def list_assignments(
    user: CurrentUser,
    session: UserSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    result = await session.execute(
        text(
            f"""SELECT {_COLUMNS} FROM public.assignments
                WHERE user_id = :user_id
                ORDER BY due_at ASC NULLS LAST, created_at DESC, id
                LIMIT :limit OFFSET :offset"""
        ),
        {"user_id": str(user.id), "limit": limit, "offset": offset},
    )
    return [AssignmentResponse.model_validate(dict(row)) for row in result.mappings().all()]


@router.post("", response_model=AssignmentResponse, status_code=status.HTTP_201_CREATED)
async def create_assignment(
    payload: AssignmentCreate, user: CurrentUser, session: UserSession
):
    data = payload.model_dump()
    await require_owned_subject(session, user.id, data["subject_id"])
    rows = await execute_returning(
        session,
        f"""INSERT INTO public.assignments
             (user_id, subject_id, title, description, due_at, status, priority, completed_at)
             VALUES (:user_id, :subject_id, :title, :description, :due_at, :status,
                     :priority, CASE WHEN :status = 'completed' THEN now() ELSE NULL END)
             RETURNING {_COLUMNS}""",
        {"user_id": str(user.id), **data},
    )
    return AssignmentResponse.model_validate(rows[0])


@router.get("/{assignment_id}", response_model=AssignmentResponse)
async def get_assignment(
    assignment_id: UUID, user: CurrentUser, session: UserSession
):
    result = await session.execute(
        text(
            f"""SELECT {_COLUMNS} FROM public.assignments
                WHERE id = :id AND user_id = :user_id"""
        ),
        {"id": str(assignment_id), "user_id": str(user.id)},
    )
    row = result.mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Assignment not found")
    return AssignmentResponse.model_validate(dict(row))


@router.patch("/{assignment_id}", response_model=AssignmentResponse)
async def update_assignment(
    assignment_id: UUID,
    payload: AssignmentUpdate,
    user: CurrentUser,
    session: UserSession,
):
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        return await get_assignment(assignment_id, user, session)
    if "subject_id" in changes:
        await require_owned_subject(session, user.id, changes["subject_id"])

    assignments = [f"{key} = :{key}" for key in changes]
    if "status" in changes:
        assignments.append(
            "completed_at = CASE "
            "WHEN :status = 'completed' AND status = 'completed' THEN completed_at "
            "WHEN :status = 'completed' THEN now() ELSE NULL END"
        )
    rows = await execute_returning(
        session,
        f"""UPDATE public.assignments SET {', '.join(assignments)}
            WHERE id = :id AND user_id = :user_id
            RETURNING {_COLUMNS}""",
        {**changes, "id": str(assignment_id), "user_id": str(user.id)},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Assignment not found")
    return AssignmentResponse.model_validate(rows[0])


@router.delete("/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_assignment(
    assignment_id: UUID, user: CurrentUser, session: UserSession
):
    rows = await execute_returning(
        session,
        """DELETE FROM public.assignments WHERE id = :id AND user_id = :user_id
           RETURNING id""",
        {"id": str(assignment_id), "user_id": str(user.id)},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Assignment not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
