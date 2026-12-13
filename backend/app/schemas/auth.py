import uuid
from datetime import datetime
from pydantic import BaseModel, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=200)
    workspace_name: str = Field(min_length=1, max_length=200)


class UserProfileResponse(BaseModel):
    user_id: uuid.UUID
    email: str
    full_name: str
    workspace_id: uuid.UUID
    workspace_name: str
    role: str
    auth_mode: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserProfileResponse


class WorkspaceResponse(BaseModel):
    id: uuid.UUID
    name: str
    legal_name: str | None
    gstin: str | None
    country: str
    default_currency: str
    created_at: datetime
    updated_at: datetime


class WorkspaceUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    legal_name: str | None = Field(default=None, max_length=255)
    gstin: str | None = Field(default=None, max_length=20)
    country: str | None = Field(default=None, max_length=100)
    default_currency: str | None = Field(default=None, max_length=10)


class WorkspaceMemberResponse(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    email: str | None
    full_name: str | None
    role: str
    created_at: datetime
