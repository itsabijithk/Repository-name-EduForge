"""Authenticated AI study tools and per-user AI history."""

import json
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.ai import AIConfigurationError, AIProviderError, complete
from core.auth import AuthenticatedUser, get_current_user
from core.database import get_user_db, user_database_session
from core.records import execute_returning


router = APIRouter(prefix="/ai", tags=["ai"])
UserSession = Annotated[AsyncSession, Depends(get_user_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]
TaskType = Literal["chat", "summarize", "quiz", "study_plan"]


class AIMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=10_000)

    @field_validator("content")
    @classmethod
    def nonblank_content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message cannot be blank")
        return value


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    messages: list[AIMessage] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def end_with_user_message(self):
        if self.messages[-1].role != "user":
            raise ValueError("The final chat message must be from the user")
        return self


class SummarizeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = Field(min_length=1, max_length=100_000)

    @field_validator("content")
    @classmethod
    def nonblank_content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Content cannot be blank")
        return value


class QuizRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = Field(min_length=1, max_length=100_000)
    question_count: int = Field(default=5, ge=1, le=20)
    difficulty: Literal["beginner", "intermediate", "advanced"] = "intermediate"

    @field_validator("content")
    @classmethod
    def nonblank_content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Content cannot be blank")
        return value


class StudyPlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goals: str = Field(min_length=1, max_length=10_000)
    days: int = Field(default=7, ge=1, le=30)
    minutes_per_day: int = Field(default=60, ge=10, le=600)
    constraints: str | None = Field(default=None, max_length=5_000)

    @field_validator("goals")
    @classmethod
    def nonblank_goals(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Goals cannot be blank")
        return value


class AIHistoryResponse(BaseModel):
    id: UUID
    user_id: UUID
    task_type: TaskType
    prompt: str
    response: str
    provider: str | None
    model: str | None
    input_tokens: int | None
    output_tokens: int | None
    created_at: datetime


_HISTORY_COLUMNS = """id, user_id, task_type, prompt, response, provider, model,
                      input_tokens, output_tokens, created_at"""
_SYSTEM_PROMPT = (
    "You are EduForge, a helpful study assistant. Give accurate, clear, age-appropriate "
    "educational help. Explain uncertainty and encourage learning rather than copying."
)


async def _create_history(
    task_type: TaskType,
    stored_prompt: str,
    messages: list[dict[str, str]],
    user: AuthenticatedUser,
) -> AIHistoryResponse:
    # Verify the schema and role before calling a billable external service, then
    # release the connection while the provider is working.
    async with user_database_session(user) as preflight_session:
        await preflight_session.execute(text("SELECT 1 FROM public.ai_history LIMIT 0"))

    try:
        completion = await complete([{"role": "system", "content": _SYSTEM_PROMPT}, *messages])
    except AIConfigurationError as exc:
        raise HTTPException(status_code=503, detail="AI service is not configured") from exc
    except AIProviderError as exc:
        raise HTTPException(status_code=502, detail="AI provider is unavailable") from exc

    async with user_database_session(user) as session:
        rows = await execute_returning(
            session,
            f"""INSERT INTO public.ai_history
                (user_id, task_type, prompt, response, provider, model, input_tokens, output_tokens)
                VALUES (:user_id, :task_type, :prompt, :response, :provider, :model,
                        :input_tokens, :output_tokens)
                RETURNING {_HISTORY_COLUMNS}""",
            {
                "user_id": str(user.id),
                "task_type": task_type,
                "prompt": stored_prompt,
                "response": completion.response,
                "provider": completion.provider,
                "model": completion.model,
                "input_tokens": completion.input_tokens,
                "output_tokens": completion.output_tokens,
            },
        )
    return AIHistoryResponse.model_validate(rows[0])


@router.post("/chat", response_model=AIHistoryResponse, status_code=status.HTTP_201_CREATED)
async def chat(payload: ChatRequest, user: CurrentUser):
    messages = [message.model_dump() for message in payload.messages]
    return await _create_history(
        "chat", json.dumps(messages, ensure_ascii=False), messages, user
    )


@router.post(
    "/summarize", response_model=AIHistoryResponse, status_code=status.HTTP_201_CREATED
)
async def summarize(payload: SummarizeRequest, user: CurrentUser):
    prompt = f"Summarize these study notes clearly:\n\n{payload.content}"
    return await _create_history(
        "summarize",
        prompt,
        [{"role": "user", "content": prompt}],
        user,
    )


@router.post("/quiz", response_model=AIHistoryResponse, status_code=status.HTTP_201_CREATED)
async def generate_quiz(payload: QuizRequest, user: CurrentUser):
    prompt = (
        f"Create {payload.question_count} {payload.difficulty} practice questions from the "
        "following material. Include an answer key with brief explanations after the questions.\n\n"
        f"{payload.content}"
    )
    return await _create_history(
        "quiz", prompt, [{"role": "user", "content": prompt}], user
    )


@router.post(
    "/study-plan", response_model=AIHistoryResponse, status_code=status.HTTP_201_CREATED
)
async def create_study_plan(
    payload: StudyPlanRequest, user: CurrentUser
):
    prompt = (
        f"Create a practical {payload.days}-day study plan with about "
        f"{payload.minutes_per_day} minutes of study per day. Goals: {payload.goals}. "
        f"Constraints: {payload.constraints or 'None provided.'}"
    )
    return await _create_history(
        "study_plan", prompt, [{"role": "user", "content": prompt}], user
    )


@router.get("/history", response_model=list[AIHistoryResponse])
async def list_ai_history(
    user: CurrentUser,
    session: UserSession,
    task_type: TaskType | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    statement = f"SELECT {_HISTORY_COLUMNS} FROM public.ai_history WHERE user_id = :user_id"
    params: dict[str, object] = {"user_id": str(user.id), "limit": limit, "offset": offset}
    if task_type is not None:
        statement += " AND task_type = :task_type"
        params["task_type"] = task_type
    statement += " ORDER BY created_at DESC, id LIMIT :limit OFFSET :offset"
    result = await session.execute(text(statement), params)
    return [
        AIHistoryResponse.model_validate(dict(row)) for row in result.mappings().all()
    ]


@router.delete("/history/{history_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_ai_history(
    history_id: UUID, user: CurrentUser, session: UserSession
):
    rows = await execute_returning(
        session,
        """DELETE FROM public.ai_history WHERE id = :id AND user_id = :user_id
           RETURNING id""",
        {"id": str(history_id), "user_id": str(user.id)},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="AI history record not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
