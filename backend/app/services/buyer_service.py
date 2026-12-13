import uuid
from decimal import Decimal
from fastapi import HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.buyer import (
    BuyerDocumentRequirement,
    BuyerProfile,
    BuyerRequirement,
    BuyerRuleVersion,
)
from app.models.invoice import InvoiceCase
from app.models.purchase_order import PurchaseOrder
from app.schemas.buyer import BuyerCreate, BuyerRequirementsUpdate, BuyerUpdate
from app.security.auth import AuthContext
from app.services.activity_service import record_activity


async def list_buyers(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    search: str | None = None,
    include_inactive: bool = False,
) -> list[BuyerProfile]:
    stmt = (
        select(BuyerProfile)
        .options(
            selectinload(BuyerProfile.requirements),
            selectinload(BuyerProfile.document_requirements),
        )
        .where(BuyerProfile.workspace_id == workspace_id)
    )
    if not include_inactive:
        stmt = stmt.where(BuyerProfile.is_active.is_(True))
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            BuyerProfile.name.ilike(pattern) | BuyerProfile.legal_name.ilike(pattern)
        )
    stmt = stmt.order_by(BuyerProfile.name.asc())
    res = await db.execute(stmt)
    return list(res.scalars().unique().all())


async def get_buyer(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    buyer_id: uuid.UUID,
) -> BuyerProfile:
    stmt = (
        select(BuyerProfile)
        .options(
            selectinload(BuyerProfile.requirements),
            selectinload(BuyerProfile.document_requirements),
        )
        .where(BuyerProfile.workspace_id == workspace_id, BuyerProfile.id == buyer_id)
    )
    res = await db.execute(stmt)
    buyer = res.scalar_one_or_none()
    if buyer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Buyer profile not found")
    return buyer


def _attach_doc_reqs_to_response_shape(buyer: BuyerProfile) -> BuyerProfile:
    # Ensure requirements has document_requirements accessible for Pydantic serialization
    if buyer.requirements is not None:
        buyer.requirements.document_requirements = buyer.document_requirements  # type: ignore[attr-defined]
    return buyer


async def create_buyer(
    db: AsyncSession,
    auth: AuthContext,
    data: BuyerCreate,
) -> BuyerProfile:
    auth.require_write_role()
    buyer = BuyerProfile(
        workspace_id=auth.workspace_id,
        name=data.name.strip(),
        legal_name=data.legal_name.strip() if data.legal_name else None,
        gstin=data.gstin.strip().upper() if data.gstin else None,
        address=data.address,
        contact_name=data.contact_name,
        contact_email=data.contact_email,
        payment_terms_days=data.payment_terms_days,
        default_currency=data.default_currency.upper(),
        notes=data.notes,
        is_active=data.is_active,
    )
    db.add(buyer)
    await db.flush()

    req_data = data.requirements or BuyerRequirementsUpdate(
        accepted_currency=data.default_currency.upper(),
    )
    req = BuyerRequirement(
        workspace_id=auth.workspace_id,
        buyer_id=buyer.id,
        requires_po=req_data.requires_po,
        requires_grn=req_data.requires_grn,
        requires_delivery_proof=req_data.requires_delivery_proof,
        requires_quality_certificate=req_data.requires_quality_certificate,
        requires_signed_invoice=req_data.requires_signed_invoice,
        requires_gstin=req_data.requires_gstin,
        requires_valid_po_date=req_data.requires_valid_po_date,
        price_tolerance_percent=req_data.price_tolerance_percent,
        price_tolerance_absolute=req_data.price_tolerance_absolute,
        quantity_tolerance_percent=req_data.quantity_tolerance_percent,
        invoice_date_window_days=req_data.invoice_date_window_days,
        accepted_currency=req_data.accepted_currency.upper(),
        submission_instructions=req_data.submission_instructions,
        additional_requirements_json=req_data.additional_requirements_json,
    )
    db.add(req)

    if req_data.document_requirements:
        for item in req_data.document_requirements:
            db.add(
                BuyerDocumentRequirement(
                    workspace_id=auth.workspace_id,
                    buyer_id=buyer.id,
                    document_type=item.document_type.upper(),
                    is_required=item.is_required,
                    description=item.description,
                )
            )

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="BUYER",
        entity_id=buyer.id,
        action="BUYER_CREATED",
        description=f"Created buyer profile '{buyer.name}'.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
    )
    await db.commit()
    loaded = await get_buyer(db, auth.workspace_id, buyer.id)
    return _attach_doc_reqs_to_response_shape(loaded)


async def update_buyer(
    db: AsyncSession,
    auth: AuthContext,
    buyer_id: uuid.UUID,
    data: BuyerUpdate,
) -> BuyerProfile:
    auth.require_write_role()
    buyer = await get_buyer(db, auth.workspace_id, buyer_id)
    updates = data.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if field == "name":
            cleaned = (value or "").strip() if isinstance(value, str) else ""
            if not cleaned:
                raise HTTPException(status_code=422, detail="Buyer name cannot be empty.")
            value = cleaned
        elif field == "gstin" and value is not None:
            value = value.strip().upper() or None
        elif field == "default_currency" and value is not None:
            value = value.strip().upper()
        elif isinstance(value, str):
            value = value.strip() or None
        setattr(buyer, field, value)

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="BUYER",
        entity_id=buyer.id,
        action="BUYER_UPDATED",
        description=f"Updated buyer profile '{buyer.name}'.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
        metadata={"updated_fields": list(updates.keys())},
    )
    await db.commit()
    loaded = await get_buyer(db, auth.workspace_id, buyer.id)
    return _attach_doc_reqs_to_response_shape(loaded)


async def archive_buyer(
    db: AsyncSession,
    auth: AuthContext,
    buyer_id: uuid.UUID,
) -> dict:
    auth.require_write_role()
    buyer = await get_buyer(db, auth.workspace_id, buyer_id)

    po_count = (
        await db.execute(
            select(PurchaseOrder.id).where(
                PurchaseOrder.workspace_id == auth.workspace_id,
                PurchaseOrder.buyer_id == buyer.id,
            ).limit(1)
        )
    ).scalar_one_or_none()
    inv_count = (
        await db.execute(
            select(InvoiceCase.id).where(
                InvoiceCase.workspace_id == auth.workspace_id,
                InvoiceCase.buyer_id == buyer.id,
            ).limit(1)
        )
    ).scalar_one_or_none()

    if po_count or inv_count:
        buyer.is_active = False
        action = "BUYER_ARCHIVED"
        desc = f"Archived buyer profile '{buyer.name}' (linked records preserved)."
        await record_activity(
            db,
            workspace_id=auth.workspace_id,
            entity_type="BUYER",
            entity_id=buyer.id,
            action=action,
            description=desc,
            actor_user_id=auth.user_id,
            actor_label=auth.actor_label,
        )
        await db.commit()
        return {"status": "archived", "buyer_id": str(buyer.id)}

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="BUYER",
        entity_id=buyer.id,
        action="BUYER_DELETED",
        description=f"Deleted unused buyer profile '{buyer.name}'.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
    )
    await db.delete(buyer)
    await db.commit()
    return {"status": "deleted", "buyer_id": str(buyer_id)}


def _req_snapshot(req: BuyerRequirement | None) -> dict | None:
    if req is None:
        return None
    return {
        "requires_po": req.requires_po,
        "requires_grn": req.requires_grn,
        "requires_delivery_proof": req.requires_delivery_proof,
        "requires_quality_certificate": req.requires_quality_certificate,
        "requires_signed_invoice": req.requires_signed_invoice,
        "requires_gstin": req.requires_gstin,
        "requires_valid_po_date": req.requires_valid_po_date,
        "price_tolerance_percent": str(req.price_tolerance_percent),
        "price_tolerance_absolute": str(req.price_tolerance_absolute),
        "quantity_tolerance_percent": str(req.quantity_tolerance_percent),
        "invoice_date_window_days": req.invoice_date_window_days,
        "accepted_currency": req.accepted_currency,
        "submission_instructions": req.submission_instructions,
    }


async def list_buyer_rule_versions(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    buyer_id: uuid.UUID,
) -> list[BuyerRuleVersion]:
    await get_buyer(db, workspace_id, buyer_id)
    stmt = (
        select(BuyerRuleVersion)
        .where(
            BuyerRuleVersion.workspace_id == workspace_id,
            BuyerRuleVersion.buyer_id == buyer_id,
        )
        .order_by(desc(BuyerRuleVersion.version_number))
    )
    return list((await db.execute(stmt)).scalars().all())


async def upsert_buyer_requirements(
    db: AsyncSession,
    auth: AuthContext,
    buyer_id: uuid.UUID,
    data: BuyerRequirementsUpdate,
) -> BuyerRequirement:
    auth.require_write_role()
    locked = await db.scalar(select(BuyerProfile.id).where(
        BuyerProfile.workspace_id == auth.workspace_id, BuyerProfile.id == buyer_id,
    ).with_for_update())
    if locked is None:
        raise HTTPException(status_code=404, detail="Buyer profile not found")
    buyer = await get_buyer(db, auth.workspace_id, buyer_id)
    req = buyer.requirements

    def document_rules(items) -> list[dict]:
        return sorted([
            {"document_type": item.document_type.upper(), "is_required": item.is_required,
             "description": item.description}
            for item in items
        ], key=lambda item: item["document_type"])

    prev_snapshot = _req_snapshot(req)
    if prev_snapshot is not None:
        prev_snapshot["document_requirements"] = document_rules(buyer.document_requirements)
    if req is None:
        req = BuyerRequirement(
            workspace_id=auth.workspace_id,
            buyer_id=buyer.id,
        )
        db.add(req)

    req.requires_po = data.requires_po
    req.requires_grn = data.requires_grn
    req.requires_delivery_proof = data.requires_delivery_proof
    req.requires_quality_certificate = data.requires_quality_certificate
    req.requires_signed_invoice = data.requires_signed_invoice
    req.requires_gstin = data.requires_gstin
    req.requires_valid_po_date = data.requires_valid_po_date
    req.price_tolerance_percent = Decimal(str(data.price_tolerance_percent))
    req.price_tolerance_absolute = Decimal(str(data.price_tolerance_absolute))
    req.quantity_tolerance_percent = Decimal(str(data.quantity_tolerance_percent))
    req.invoice_date_window_days = data.invoice_date_window_days
    req.accepted_currency = data.accepted_currency.upper()
    req.submission_instructions = data.submission_instructions
    req.additional_requirements_json = data.additional_requirements_json

    if data.document_requirements is not None:
        for existing in list(buyer.document_requirements):
            await db.delete(existing)
        await db.flush()
        for item in data.document_requirements:
            db.add(
                BuyerDocumentRequirement(
                    workspace_id=auth.workspace_id,
                    buyer_id=buyer.id,
                    document_type=item.document_type.upper(),
                    is_required=item.is_required,
                    description=item.description,
                )
            )

    new_snapshot = _req_snapshot(req) or {}
    new_snapshot["document_requirements"] = document_rules(
        data.document_requirements if data.document_requirements is not None else buyer.document_requirements
    )
    changed_fields = (
        [k for k, v in new_snapshot.items() if prev_snapshot.get(k) != v]
        if prev_snapshot
        else list(new_snapshot.keys())
    )
    max_ver = (
        await db.execute(
            select(func.coalesce(func.max(BuyerRuleVersion.version_number), 0)).where(
                BuyerRuleVersion.workspace_id == auth.workspace_id,
                BuyerRuleVersion.buyer_id == buyer.id,
            )
        )
    ).scalar_one()
    db.add(
        BuyerRuleVersion(
            workspace_id=auth.workspace_id,
            buyer_id=buyer.id,
            version_number=int(max_ver) + 1,
            previous_snapshot=prev_snapshot,
            new_snapshot=new_snapshot,
            changed_fields=changed_fields,
            changed_by=auth.user_id,
            changed_by_label=auth.actor_label,
        )
    )

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="BUYER",
        entity_id=buyer.id,
        action="BUYER_REQUIREMENTS_UPDATED",
        description=f"Updated invoice validation requirements for '{buyer.name}'.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
        metadata={"version": int(max_ver) + 1, "previous": prev_snapshot, "updated": new_snapshot},
    )
    await db.commit()
    loaded = await get_buyer(db, auth.workspace_id, buyer.id)
    assert loaded.requirements is not None
    loaded.requirements.document_requirements = loaded.document_requirements  # type: ignore[attr-defined]
    return loaded.requirements
