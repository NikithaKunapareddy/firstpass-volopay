import hashlib
import json
import uuid
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import ActivityEvent
from app.models.invoice import InvoiceCase
from app.security.auth import AuthContext
from app.services.activity_service import record_activity
from app.services.invoice_service import get_invoice_orm

Decision = Literal["accepted", "review"]
HEADER_KEYS = (
    "invoice_number", "invoice_date", "due_date", "supplier_name", "supplier_gstin",
    "buyer_name", "po_reference", "subtotal", "tax_amount", "total_amount",
)


class FieldReviewUpdate(BaseModel):
    revision: str = Field(min_length=64, max_length=64)
    decisions: dict[str, Decision] = Field(min_length=1, max_length=250)


async def field_review(
    db: AsyncSession,
    auth: AuthContext,
    invoice_id: uuid.UUID,
    document_id: uuid.UUID,
    update: FieldReviewUpdate | None = None,
) -> dict:
    if update:
        auth.require_write_role()
        locked = await db.scalar(
            select(InvoiceCase.id)
            .where(InvoiceCase.id == invoice_id, InvoiceCase.workspace_id == auth.workspace_id)
            .with_for_update()
        )
        if locked is None:
            raise HTTPException(status_code=404, detail="Invoice not found")

    invoice = await get_invoice_orm(db, auth.workspace_id, invoice_id)
    document = next((item for item in invoice.documents if item.id == document_id), None)
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found on this invoice")

    values = {key: str(getattr(invoice, key)) for key in HEADER_KEYS if key not in {"buyer_name", "po_reference"}}
    values.update(buyer_name=invoice.buyer.name, po_reference=invoice.po_reference_text or (
        invoice.purchase_order.po_number if invoice.purchase_order else ""
    ))
    for line in invoice.lines:
        for attr in ("description", "quantity", "unit_price"):
            values[f"{line.id}.{attr}"] = str(getattr(line, attr))
    snapshot = hashlib.sha256(json.dumps(
        [document.sha256_hash, invoice.currency, values], sort_keys=True
    ).encode()).hexdigest()

    decisions: dict[str, Decision] = {}
    event = None
    events = await db.stream_scalars(
        select(ActivityEvent)
        .where(
            ActivityEvent.workspace_id == auth.workspace_id,
            ActivityEvent.entity_type == "INVOICE",
            ActivityEvent.entity_id == invoice.id,
            ActivityEvent.action == "INVOICE_FIELDS_REVIEWED",
        )
        .order_by(ActivityEvent.created_at.desc(), ActivityEvent.id.desc())
    )
    try:
        async for candidate in events:
            metadata = candidate.metadata_json or {}
            if metadata.get("document_id") == str(document_id) and metadata.get("snapshot") == snapshot:
                event = candidate
                decisions = metadata["decisions"]
                break
    finally:
        await events.close()

    def revision(event_id: uuid.UUID | None) -> str:
        return hashlib.sha256(f"{snapshot}/{event_id}".encode()).hexdigest()

    if update:
        if revision(event.id if event else None) != update.revision:
            raise HTTPException(status_code=409, detail="The source or review changed. Reload it before saving.")
        if not update.decisions.keys() <= values.keys():
            raise HTTPException(status_code=422, detail="A review field does not belong to this invoice.")
        decisions = {**decisions, **update.decisions}
        event = await record_activity(
            db,
            workspace_id=auth.workspace_id,
            entity_type="INVOICE",
            entity_id=invoice.id,
            action="INVOICE_FIELDS_REVIEWED",
            description=f"Reviewed {len(update.decisions)} fields on {invoice.invoice_number}.",
            actor_user_id=auth.user_id,
            actor_label=auth.actor_label,
            metadata={
                "document_id": str(document_id),
                "snapshot": snapshot,
                "decisions": decisions,
                "changes": update.decisions,
            },
        )
        await db.commit()

    return {"revision": revision(event.id if event else None), "decisions": decisions}
