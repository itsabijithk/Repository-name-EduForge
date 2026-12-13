"""Supabase-backed registration and password sign-in endpoints."""

from uuid import UUID

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, field_validator

from core.supabase_auth import (
    SupabaseAuthConfigurationError,
    SupabaseAuthRejected,
    SupabaseAuthUnavailable,
    login as supabase_login,
    signup as supabase_signup,
)


router = APIRouter(prefix="/auth", tags=["auth"])


class RegistrationSubject(BaseModel):
    model_config = ConfigDict(extra="ignore")

    code: str = Field(min_length=1, max_length=12)
    name: str = Field(min_length=1, max_length=120)

    @field_validator("code", "name")
    @classmethod
    def strip_subject_values(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Subject values cannot be blank")
        return value


class RegistrationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    full_name: str = Field(alias="fullName", min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=6, max_length=128)
    program: str | None = Field(default=None, max_length=120)
    semester: str | None = Field(default=None, max_length=60)
    selected_subjects: list[RegistrationSubject] = Field(
        default_factory=list, alias="selectedSubjects", max_length=50
    )

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Full name is required")
        return value

    @field_validator("program", "semester")
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().lower()
        if "@" not in value or any(character.isspace() for character in value):
            raise ValueError("Enter a valid email address")
        return value


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().lower()
        if "@" not in value or any(character.isspace() for character in value):
            raise ValueError("Enter a valid email address")
        return value


class AuthenticatedUserResponse(BaseModel):
    id: UUID
    email: str
    fullName: str
    initials: str
    program: str | None = None
    semester: str | None = None
    selectedSubjects: list[RegistrationSubject] = Field(default_factory=list)


class AuthResponse(BaseModel):
    access_token: str | None = None
    token_type: str | None = None
    user: AuthenticatedUserResponse
    email_confirmation_required: bool = False


def _raise_auth_error(exc: Exception, *, is_login: bool = False) -> None:
    if isinstance(exc, SupabaseAuthConfigurationError):
        raise HTTPException(
            status_code=503, detail="Supabase Auth is not configured"
        ) from exc
    if isinstance(exc, SupabaseAuthRejected):
        if exc.status_code == 429:
            raise HTTPException(
                status_code=429,
                detail="Too many authentication attempts; try again later.",
            ) from exc
        if is_login and exc.status_code in {400, 401, 403}:
            raise HTTPException(
                status_code=401, detail="Invalid email or password."
            ) from exc
        if 400 <= exc.status_code < 500:
            raise HTTPException(
                status_code=400, detail="Supabase Auth rejected the request."
            ) from exc
    raise HTTPException(status_code=503, detail="Supabase Auth is unavailable") from exc


def _auth_response(payload: dict, *, allow_confirmation: bool) -> AuthResponse:
    raw_user = payload.get("user")
    if not isinstance(raw_user, dict) and payload.get("id"):
        raw_user = payload
    if not isinstance(raw_user, dict):
        raise HTTPException(
            status_code=502, detail="Supabase Auth returned an invalid response"
        )

    user_id = raw_user.get("id")
    email = raw_user.get("email")
    metadata = raw_user.get("user_metadata") or raw_user.get("raw_user_meta_data") or {}
    if not isinstance(metadata, dict) or not user_id or not isinstance(email, str):
        raise HTTPException(
            status_code=502, detail="Supabase Auth returned an invalid response"
        )

    full_name = metadata.get("display_name") or email.split("@", 1)[0]
    if not isinstance(full_name, str):
        full_name = email.split("@", 1)[0]
    initials = (
        "".join(part[0] for part in full_name.split() if part)[:2].upper() or "ST"
    )

    try:
        user = AuthenticatedUserResponse(
            id=user_id,
            email=email,
            fullName=full_name,
            initials=initials,
            program=metadata.get("program"),
            semester=metadata.get("semester"),
            selectedSubjects=metadata.get("selected_subjects") or [],
        )
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=502, detail="Supabase Auth returned an invalid response"
        ) from exc

    access_token = payload.get("access_token")
    if access_token is not None and not isinstance(access_token, str):
        raise HTTPException(
            status_code=502, detail="Supabase Auth returned an invalid response"
        )
    token_type = payload.get("token_type")
    if token_type is not None and not isinstance(token_type, str):
        raise HTTPException(
            status_code=502, detail="Supabase Auth returned an invalid response"
        )
    if not access_token and not allow_confirmation:
        raise HTTPException(
            status_code=502, detail="Supabase Auth returned an invalid response"
        )

    return AuthResponse(
        access_token=access_token,
        token_type=token_type or ("bearer" if access_token else None),
        user=user,
        email_confirmation_required=allow_confirmation and not access_token,
    )


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(payload: RegistrationRequest) -> AuthResponse:
    full_name = payload.full_name.strip()
    if not full_name:
        raise HTTPException(status_code=422, detail="Full name is required.")

    metadata = {"display_name": full_name}
    if payload.program:
        metadata["program"] = payload.program
    if payload.semester:
        metadata["semester"] = payload.semester
    if payload.selected_subjects:
        metadata["selected_subjects"] = [
            subject.model_dump() for subject in payload.selected_subjects
        ]

    try:
        auth_payload = supabase_signup(payload.email, payload.password, metadata)
    except (
        SupabaseAuthConfigurationError,
        SupabaseAuthRejected,
        SupabaseAuthUnavailable,
    ) as exc:
        _raise_auth_error(exc)
    return _auth_response(auth_payload, allow_confirmation=True)


@router.post("/login", response_model=AuthResponse)
def authenticate(payload: LoginRequest) -> AuthResponse:
    try:
        auth_payload = supabase_login(payload.email, payload.password)
    except (
        SupabaseAuthConfigurationError,
        SupabaseAuthRejected,
        SupabaseAuthUnavailable,
    ) as exc:
        _raise_auth_error(exc, is_login=True)
    return _auth_response(auth_payload, allow_confirmation=False)
