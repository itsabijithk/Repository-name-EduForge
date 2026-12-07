"""Student dashboard summary endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import AuthenticatedUser, get_current_user
from core.database import get_user_db


router = APIRouter(prefix="/dashboard", tags=["dashboard"])
UserSession = Annotated[AsyncSession, Depends(get_user_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]


class DashboardSummary(BaseModel):
    subject_count: int
    assignment_count: int
    pending_assignment_count: int
    in_progress_assignment_count: int
    completed_assignment_count: int
    overdue_assignment_count: int
    skill_count: int
    latest_skill_progress_count: int


@router.get("/summary", response_model=DashboardSummary)
async def dashboard_summary(user: CurrentUser, session: UserSession):
    result = await session.execute(
        text(
            """SELECT
                (SELECT count(*) FROM public.subjects WHERE user_id = :user_id) AS subject_count,
                (SELECT count(*) FROM public.assignments WHERE user_id = :user_id) AS assignment_count,
                (SELECT count(*) FROM public.assignments
                    WHERE user_id = :user_id AND status = 'pending') AS pending_assignment_count,
                (SELECT count(*) FROM public.assignments
                    WHERE user_id = :user_id AND status = 'in_progress') AS in_progress_assignment_count,
                (SELECT count(*) FROM public.assignments
                    WHERE user_id = :user_id AND status = 'completed') AS completed_assignment_count,
                (SELECT count(*) FROM public.assignments
                    WHERE user_id = :user_id AND status <> 'completed'
                      AND due_at < now()) AS overdue_assignment_count,
                (SELECT count(*) FROM public.skills WHERE user_id = :user_id) AS skill_count,
                (SELECT count(*) FROM (
                    SELECT DISTINCT ON (skill_id) skill_id
                    FROM public.skill_progress WHERE user_id = :user_id
                    ORDER BY skill_id, recorded_at DESC, id DESC
                ) AS latest_per_skill) AS latest_skill_progress_count"""
        ),
        {"user_id": str(user.id)},
    )
    row = result.mappings().one()
    return DashboardSummary.model_validate(dict(row))
