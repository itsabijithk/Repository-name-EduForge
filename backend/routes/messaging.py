"""Private student conversations and group messaging endpoints."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.auth import AuthenticatedUser, get_current_user
from core.database import get_user_db


router = APIRouter(prefix="/messaging", tags=["messaging"])
User = Annotated[AuthenticatedUser, Depends(get_current_user)]
UserSession = Annotated[AsyncSession, Depends(get_user_db)]


class StudentPreview(BaseModel):
    id: UUID
    display_name: str


class DirectConversationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    student_id: UUID


class GroupConversationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    member_ids: list[UUID] = Field(default_factory=list, max_length=100)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Group name cannot be blank")
        return value

    @field_validator("member_ids")
    @classmethod
    def unique_members(cls, value: list[UUID]) -> list[UUID]:
        if len(set(value)) != len(value):
            raise ValueError("Group member IDs must be unique")
        return value


class AddMembersInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    member_ids: list[UUID] = Field(min_length=1, max_length=100)

    @field_validator("member_ids")
    @classmethod
    def unique_members(cls, value: list[UUID]) -> list[UUID]:
        if len(set(value)) != len(value):
            raise ValueError("Group member IDs must be unique")
        return value


class MessageInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = Field(min_length=1, max_length=10000)

    @field_validator("content")
    @classmethod
    def clean_content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message cannot be blank")
        return value


class ConversationCreated(BaseModel):
    id: UUID


class ConversationSummary(BaseModel):
    id: UUID
    kind: str
    name: str | None
    peer_name: str | None
    last_message: str | None
    created_at: datetime
    last_message_at: datetime | None
    unread_count: int
    can_add_members: bool


class MessageResponse(BaseModel):
    id: UUID
    conversation_id: UUID
    user_id: UUID
    sender_name: str
    content: str
    created_at: datetime


async def _require_member(session: AsyncSession, conversation_id: UUID) -> None:
    result = await session.execute(
        text("""SELECT id FROM public.conversations
               WHERE id = :conversation_id
                 AND public.eduforge_is_conversation_member(id)"""),
        {"conversation_id": str(conversation_id)},
    )
    if result.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Conversation not found")


async def _valid_student_ids(session: AsyncSession, user_ids: list[UUID]) -> bool:
    result = await session.execute(
        text("SELECT public.eduforge_validate_student_ids(CAST(:user_ids AS uuid[]))"),
        {"user_ids": user_ids},
    )
    return bool(result.scalar_one())


@router.get("/students", response_model=list[StudentPreview])
async def search_students(
    user: User,
    session: UserSession,
    q: Annotated[str, Query(min_length=2, max_length=80)],
    limit: Annotated[int, Query(ge=1, le=20)] = 20,
):
    result = await session.execute(
        text("SELECT id, display_name FROM public.eduforge_search_students(:query, :limit)"),
        {"query": q.strip(), "limit": limit},
    )
    return [StudentPreview.model_validate(dict(row)) for row in result.mappings().all()]


@router.get("/conversations", response_model=list[ConversationSummary])
async def list_conversations(user: User, session: UserSession):
    result = await session.execute(
        text("""
            SELECT c.id, c.kind, c.name, c.created_at, c.last_message_at,
                (c.created_by = :user_id) AS can_add_members,
                CASE WHEN c.kind = 'direct' THEN (
                    SELECT cm.display_name
                    FROM public.eduforge_conversation_members(c.id) AS cm
                    WHERE cm.user_id <> :user_id
                    LIMIT 1
                ) ELSE NULL END AS peer_name,
                (SELECT m.content FROM public.messages AS m
                    WHERE m.conversation_id = c.id
                    ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message,
                (SELECT count(*) FROM public.messages AS m
                    WHERE m.conversation_id = c.id
                      AND m.user_id <> :user_id
                      AND m.created_at > coalesce(me.last_read_at, '-infinity'::timestamptz)
                ) AS unread_count
            FROM public.conversations AS c
            JOIN public.conversation_members AS me
              ON me.conversation_id = c.id AND me.user_id = :user_id
            ORDER BY coalesce(c.last_message_at, c.created_at) DESC, c.id
            LIMIT 100
        """),
        {"user_id": str(user.id)},
    )
    return [ConversationSummary.model_validate(dict(row)) for row in result.mappings().all()]


@router.post("/direct", response_model=ConversationCreated, status_code=status.HTTP_201_CREATED)
async def create_direct_conversation(
    payload: DirectConversationInput, user: User, session: UserSession
):
    if payload.student_id == user.id:
        raise HTTPException(status_code=422, detail="You cannot start a conversation with yourself")
    if not await _valid_student_ids(session, [payload.student_id]):
        raise HTTPException(status_code=404, detail="Student not found")

    user_a, user_b = sorted((user.id, payload.student_id))
    result = await session.execute(
        text("""
            INSERT INTO public.conversations (kind, created_by, direct_user_a, direct_user_b)
            VALUES ('direct', :created_by, :user_a, :user_b)
            ON CONFLICT (direct_user_a, direct_user_b) DO NOTHING
            RETURNING id
        """),
        {"created_by": str(user.id), "user_a": str(user_a), "user_b": str(user_b)},
    )
    conversation_id = result.scalar_one_or_none()
    if conversation_id is None:
        existing = await session.execute(
            text("""SELECT id FROM public.conversations
                   WHERE kind = 'direct' AND direct_user_a = :user_a AND direct_user_b = :user_b"""),
            {"user_a": str(user_a), "user_b": str(user_b)},
        )
        conversation_id = existing.scalar_one_or_none()
    else:
        for member_id in (user_a, user_b):
            await session.execute(
                text("""INSERT INTO public.conversation_members (conversation_id, user_id)
                       VALUES (:conversation_id, :user_id)"""),
                {"conversation_id": str(conversation_id), "user_id": str(member_id)},
            )
    if conversation_id is None:
        raise HTTPException(status_code=500, detail="Could not create conversation")
    return ConversationCreated(id=conversation_id)


@router.post("/groups", response_model=ConversationCreated, status_code=status.HTTP_201_CREATED)
async def create_group_conversation(
    payload: GroupConversationInput, user: User, session: UserSession
):
    member_ids = [member_id for member_id in payload.member_ids if member_id != user.id]
    if len(member_ids) != len(payload.member_ids):
        raise HTTPException(status_code=422, detail="Do not include yourself in the member list")
    if not await _valid_student_ids(session, member_ids):
        raise HTTPException(status_code=422, detail="One or more group members are invalid")

    result = await session.execute(
        text("""INSERT INTO public.conversations (kind, name, created_by)
               VALUES ('group', :name, :created_by) RETURNING id"""),
        {"name": payload.name, "created_by": str(user.id)},
    )
    conversation_id = result.scalar_one()
    await session.execute(
        text("""INSERT INTO public.conversation_members (conversation_id, user_id, role)
               VALUES (:conversation_id, :user_id, 'owner')"""),
        {"conversation_id": str(conversation_id), "user_id": str(user.id)},
    )
    for member_id in member_ids:
        await session.execute(
            text("""INSERT INTO public.conversation_members (conversation_id, user_id)
                   VALUES (:conversation_id, :user_id)"""),
            {"conversation_id": str(conversation_id), "user_id": str(member_id)},
        )
    return ConversationCreated(id=conversation_id)


@router.post("/conversations/{conversation_id}/members", status_code=status.HTTP_200_OK)
async def add_group_members(
    conversation_id: UUID, payload: AddMembersInput, user: User, session: UserSession
):
    result = await session.execute(
        text("""SELECT kind, created_by FROM public.conversations WHERE id = :id"""),
        {"id": str(conversation_id)},
    )
    conversation = result.mappings().one_or_none()
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if conversation["kind"] != "group":
        raise HTTPException(status_code=409, detail="Members can only be added to group conversations")
    if conversation["created_by"] != user.id:
        raise HTTPException(status_code=403, detail="Only the group owner can add members")
    member_ids = [member_id for member_id in payload.member_ids if member_id != user.id]
    if len(member_ids) != len(payload.member_ids):
        raise HTTPException(status_code=422, detail="Do not include yourself in the member list")
    if not await _valid_student_ids(session, member_ids):
        raise HTTPException(status_code=422, detail="One or more group members are invalid")

    added = 0
    for member_id in member_ids:
        result = await session.execute(
            text("""INSERT INTO public.conversation_members (conversation_id, user_id)
                   VALUES (:conversation_id, :user_id)
                   ON CONFLICT (conversation_id, user_id) DO NOTHING"""),
            {"conversation_id": str(conversation_id), "user_id": str(member_id)},
        )
        added += max(result.rowcount or 0, 0)
    return {"added": added}


@router.get("/conversations/{conversation_id}/messages", response_model=list[MessageResponse])
async def list_messages(
    conversation_id: UUID,
    user: User,
    session: UserSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 100,
):
    await _require_member(session, conversation_id)
    result = await session.execute(
        text("""SELECT id, conversation_id, user_id, content, created_at
               FROM public.messages WHERE conversation_id = :conversation_id
               ORDER BY created_at DESC, id DESC LIMIT :limit"""),
        {"conversation_id": str(conversation_id), "limit": limit},
    )
    messages = list(result.mappings().all())
    members_result = await session.execute(
        text("SELECT user_id, display_name FROM public.eduforge_conversation_members(:id)"),
        {"id": str(conversation_id)},
    )
    member_names = {row["user_id"]: row["display_name"] for row in members_result.mappings().all()}
    return [
        MessageResponse(**dict(row), sender_name=member_names.get(row["user_id"], "Student"))
        for row in reversed(messages)
    ]


@router.post("/conversations/{conversation_id}/messages", response_model=MessageResponse, status_code=status.HTTP_201_CREATED)
async def send_message(
    conversation_id: UUID, payload: MessageInput, user: User, session: UserSession
):
    await _require_member(session, conversation_id)
    result = await session.execute(
        text("""INSERT INTO public.messages (conversation_id, user_id, content)
               VALUES (:conversation_id, :user_id, :content)
               RETURNING id, conversation_id, user_id, content, created_at"""),
        {"conversation_id": str(conversation_id), "user_id": str(user.id), "content": payload.content},
    )
    row = dict(result.mappings().one())
    members_result = await session.execute(
        text("SELECT user_id, display_name FROM public.eduforge_conversation_members(:id)"),
        {"id": str(conversation_id)},
    )
    member_names = {member["user_id"]: member["display_name"] for member in members_result.mappings().all()}
    return MessageResponse(**row, sender_name=member_names.get(user.id, "Student"))


@router.post("/conversations/{conversation_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_conversation_read(conversation_id: UUID, user: User, session: UserSession):
    result = await session.execute(
        text("""UPDATE public.conversation_members SET last_read_at = now()
               WHERE conversation_id = :conversation_id AND user_id = :user_id
               RETURNING conversation_id"""),
        {"conversation_id": str(conversation_id), "user_id": str(user.id)},
    )
    if result.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
