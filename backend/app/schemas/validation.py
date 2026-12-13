import uuid
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


class FindingResolutionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    finding_id: uuid.UUID
    resolution_type: str
    resolution_reason: str
    resolved_by: uuid.UUID | None
    created_at: datetime


class ValidationFindingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    validation_run_id: uuid.UUID
    invoice_id: uuid.UUID
    finding_code: str
    category: str
    severity: str
    title: str
    description: str
    field_name: str | None
    expected_value: str | None
    actual_value: str | None
    status: str
    created_at: datetime
    updated_at: datetime
    resolutions: list[FindingResolutionResponse] = Field(default_factory=list)


class ValidationRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    invoice_id: uuid.UUID
    run_number: int
    overall_status: str
    total_checks: int
    passed_checks: int
    failed_checks: int
    warning_checks: int
    check_results: dict[str, str] | None = None
    started_at: datetime
    completed_at: datetime
    created_by: uuid.UUID | None
    findings: list[ValidationFindingResponse] = Field(default_factory=list)


class FindingActionRequest(BaseModel):
    resolution_reason: str = Field(min_length=3, max_length=1000)


class SubmissionChecklistItem(BaseModel):
    document_type: str
    required: bool
    uploaded: bool
    matching_files: list[str] = Field(default_factory=list)


class SubmissionChecklistResponse(BaseModel):
    invoice_id: uuid.UUID
    invoice_number: str
    readiness_status: str
    required_documents: list[SubmissionChecklistItem]
    completed_documents: list[str]
    missing_documents: list[str]
    claude_supplied_source_document_names: list[str]
    outstanding_blockers: list[ValidationFindingResponse]
    remaining_warnings: list[ValidationFindingResponse]
    is_ready_for_submission: bool
