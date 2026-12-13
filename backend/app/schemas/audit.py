import uuid
from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field


class ActivityEventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    entity_type: str
    entity_id: uuid.UUID
    actor_user_id: uuid.UUID | None
    actor_label: str | None
    action: str
    description: str
    metadata_json: dict | None
    created_at: datetime


class McpApiKeyCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    scopes: list[str] = Field(default_factory=lambda: ["read", "write"])
    expires_in_days: int | None = Field(default=None, ge=1, le=3650)


class McpApiKeyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    key_prefix: str
    scopes: str
    last_used_at: datetime | None
    expires_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime


class McpApiKeyCreatedResponse(McpApiKeyResponse):
    raw_key: str


class DashboardSummaryResponse(BaseModel):
    currency: str
    currencies: list[str]
    total_invoices: int
    blocked_invoices: int
    needs_review_invoices: int
    ready_for_submission_invoices: int
    submitted_invoices: int
    paid_invoices: int
    outstanding_value: Decimal
    attention_required_count: int
    status_distribution: list[dict]
    value_by_status: list[dict]
    monthly_trend: list[dict]
    attention_queue: list[dict]
