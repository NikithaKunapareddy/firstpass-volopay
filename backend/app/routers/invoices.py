import uuid
from datetime import date
from decimal import Decimal
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_auth
from app.schemas.invoice import (
    InvoiceCreate,
    InvoiceDetailResponse,
    InvoiceSummaryResponse,
    InvoiceUpdate,
    StatusActionRequest,
)
from app.schemas.validation import (
    FindingActionRequest,
    SubmissionChecklistResponse,
    ValidationFindingResponse,
    ValidationRunResponse,
)
from app.security.auth import AuthContext
from app.services import field_review_service, invoice_service
from app.services.field_review_service import FieldReviewUpdate

router = APIRouter(tags=["invoices", "validation"])


@router.get("/api/v1/invoices", response_model=list[InvoiceSummaryResponse])
async def list_invoices(
    buyer_id: uuid.UUID | None = None,
    purchase_order_id: uuid.UUID | None = None,
    status: str | None = None,
    validation_status: str | None = None,
    search: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    min_amount: Decimal | None = Query(default=None),
    max_amount: Decimal | None = Query(default=None),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.list_invoices(
        db,
        auth.workspace_id,
        buyer_id=buyer_id,
        purchase_order_id=purchase_order_id,
        status_filter=status,
        validation_status=validation_status,
        search=search,
        date_from=date_from,
        date_to=date_to,
        min_amount=min_amount,
        max_amount=max_amount,
    )


@router.post("/api/v1/invoices", response_model=InvoiceDetailResponse, status_code=201)
async def create_invoice(
    payload: InvoiceCreate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.create_invoice(db, auth, payload)


@router.get("/api/v1/invoices/{invoice_id}", response_model=InvoiceDetailResponse)
async def get_invoice(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    inv = await invoice_service.get_invoice_orm(db, auth.workspace_id, invoice_id)
    return invoice_service.to_invoice_detail(inv)


@router.patch("/api/v1/invoices/{invoice_id}", response_model=InvoiceDetailResponse)
async def update_invoice(
    invoice_id: uuid.UUID,
    payload: InvoiceUpdate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.update_invoice(db, auth, invoice_id, payload)


@router.post("/api/v1/invoices/{invoice_id}/validate", response_model=ValidationRunResponse)
async def validate_invoice(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.run_validation(db, auth, invoice_id)


@router.get("/api/v1/invoices/{invoice_id}/validation-runs", response_model=list[ValidationRunResponse])
async def get_validation_runs(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.list_validation_runs(db, auth.workspace_id, invoice_id)


@router.get("/api/v1/invoices/{invoice_id}/findings", response_model=list[ValidationFindingResponse])
async def get_findings(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.list_latest_findings(db, auth.workspace_id, invoice_id)


@router.get("/api/v1/invoices/{invoice_id}/checklist", response_model=SubmissionChecklistResponse)
async def get_checklist(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.get_submission_checklist(db, auth.workspace_id, invoice_id)


@router.post("/api/v1/invoices/{invoice_id}/findings/{finding_id}/resolve", response_model=ValidationFindingResponse)
async def resolve_finding(
    invoice_id: uuid.UUID,
    finding_id: uuid.UUID,
    payload: FindingActionRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.resolve_or_waive_finding(
        db, auth, invoice_id, finding_id, action_type="FIXED", reason=payload.resolution_reason
    )


@router.post("/api/v1/invoices/{invoice_id}/findings/{finding_id}/waive", response_model=ValidationFindingResponse)
async def waive_finding(
    invoice_id: uuid.UUID,
    finding_id: uuid.UUID,
    payload: FindingActionRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.resolve_or_waive_finding(
        db, auth, invoice_id, finding_id, action_type="WAIVED", reason=payload.resolution_reason
    )


@router.post("/api/v1/invoices/{invoice_id}/mark-ready", response_model=InvoiceDetailResponse)
async def mark_ready(
    invoice_id: uuid.UUID,
    payload: StatusActionRequest | None = None,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.transition_invoice_status(
        db, auth, invoice_id, "READY_FOR_SUBMISSION", note=payload.note if payload else None
    )


@router.post("/api/v1/invoices/{invoice_id}/mark-submitted", response_model=InvoiceDetailResponse)
async def mark_submitted(
    invoice_id: uuid.UUID,
    payload: StatusActionRequest | None = None,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.transition_invoice_status(
        db, auth, invoice_id, "SUBMITTED", note=payload.note if payload else None
    )


@router.post("/api/v1/invoices/{invoice_id}/mark-acknowledged", response_model=InvoiceDetailResponse)
async def mark_acknowledged(
    invoice_id: uuid.UUID,
    payload: StatusActionRequest | None = None,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.transition_invoice_status(
        db, auth, invoice_id, "ACKNOWLEDGED", note=payload.note if payload else None
    )


@router.post("/api/v1/invoices/{invoice_id}/mark-disputed", response_model=InvoiceDetailResponse)
async def mark_disputed(
    invoice_id: uuid.UUID,
    payload: StatusActionRequest | None = None,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.transition_invoice_status(
        db, auth, invoice_id, "DISPUTED", note=payload.note if payload else None
    )


from pydantic import BaseModel

class BulkValidateRequest(BaseModel):
    invoice_ids: list[uuid.UUID]


@router.post("/api/v1/invoices/bulk-validate")
async def bulk_validate_invoices(
    payload: BulkValidateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    results = []
    for iid in payload.invoice_ids[:25]:
        try:
            run = await invoice_service.run_validation(db, auth, iid)
            results.append({"invoice_id": str(iid), "ok": True, "overall_status": run.overall_status})
        except Exception as exc:
            results.append({"invoice_id": str(iid), "ok": False, "error": str(exc)})
    return {"results": results}


@router.get("/api/v1/invoices/{invoice_id}/certificate")
async def get_certificate(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    cert = await invoice_service.get_latest_certificate(db, auth.workspace_id, invoice_id)
    return {"certificate": cert}


@router.post("/api/v1/invoices/{invoice_id}/certificate")
async def create_certificate(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    cert = await invoice_service.issue_readiness_certificate(db, auth, invoice_id)
    return {"certificate": cert}


@router.get("/api/v1/invoices/{invoice_id}/validation-compare")
async def compare_validations(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.compare_validation_runs(db, auth.workspace_id, invoice_id)


@router.post("/api/v1/invoices/{invoice_id}/mark-paid", response_model=InvoiceDetailResponse)
async def mark_paid(
    invoice_id: uuid.UUID,
    payload: StatusActionRequest | None = None,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.transition_invoice_status(
        db, auth, invoice_id, "PAID", note=payload.note if payload else None
    )


@router.get("/api/v1/invoices/{invoice_id}/documents/{document_id}/field-review")
async def get_field_review(
    invoice_id: uuid.UUID,
    document_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await field_review_service.field_review(db, auth, invoice_id, document_id)


@router.put("/api/v1/invoices/{invoice_id}/documents/{document_id}/field-review")
async def save_field_review(
    invoice_id: uuid.UUID,
    document_id: uuid.UUID,
    payload: FieldReviewUpdate,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await field_review_service.field_review(db, auth, invoice_id, document_id, payload)



@router.get("/api/v1/invoices/{invoice_id}/po-match")
async def get_invoice_po_match(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await invoice_service.get_invoice_po_match(db, auth.workspace_id, invoice_id)
