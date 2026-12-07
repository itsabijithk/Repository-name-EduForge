"""Shared ownership and conflict helpers for authenticated record APIs."""

from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession


async def require_owned_subject(
    session: AsyncSession, user_id: UUID, subject_id: UUID | None
) -> None:
    """Reject missing or foreign subjects without revealing whether they exist."""
    if subject_id is None:
        return
    result = await session.execute(
        text("SELECT id FROM public.subjects WHERE id = :id AND user_id = :user_id"),
        {"id": str(subject_id), "user_id": str(user_id)},
    )
    if result.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Subject not found")


async def execute_returning(
    session: AsyncSession, statement: str, params: dict[str, Any]
) -> list[dict[str, Any]]:
    """Run a write in a savepoint and return its rows, mapping conflicts to 409."""
    try:
        async with session.begin_nested():
            result = await session.execute(text(statement), params)
            rows = [dict(row) for row in result.mappings().all()]
    except IntegrityError as exc:
        raise HTTPException(
            status_code=409,
            detail="The change conflicts with existing EduForge data",
        ) from exc
    return rows
