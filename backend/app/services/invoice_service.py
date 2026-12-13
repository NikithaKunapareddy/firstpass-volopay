import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from fastapi import HTTPException, status
from fastapi.encoders import jsonable_encoder
from sqlalchemy import desc, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.buyer import BuyerProfile, BuyerRuleVersion
from app.models.invoice import Document, InvoiceCase, InvoiceLine
from app.models.purchase_order import GoodsReceipt, PurchaseOrder
from app.models.validation import (
    FindingResolution,
    ReadinessCertificate,
    ValidationFinding,
    ValidationRun,
)
from app.schemas.invoice import (
    InvoiceCreate,
    InvoiceDetailResponse,
    InvoiceSummaryResponse,
    InvoiceUpdate,
)
from app.schemas.validation import (
    SubmissionChecklistItem,
    SubmissionChecklistResponse,
)
from app.security.auth import AuthContext
from app.services.activity_service import record_activity
from app.services.buyer_service import get_buyer
from app.services.po_service import billed_by_line, get_purchase_order_orm
from app.validators.helpers import money, normalize_identifier, normalize_text
from app.validators.invoice_validator import evaluate_invoice_validation, match_po_line

PRE_SUBMISSION_STATUSES = {"DRAFT", "BLOCKED", "NEEDS_REVIEW", "READY_FOR_SUBMISSION"}

ALLOWED_STATUS_TRANSITIONS: dict[str, set[str]] = {
    "DRAFT": {"BLOCKED", "NEEDS_REVIEW", "READY_FOR_SUBMISSION"},
    "BLOCKED": {"NEEDS_REVIEW", "READY_FOR_SUBMISSION"},
    "NEEDS_REVIEW": {"BLOCKED", "READY_FOR_SUBMISSION"},
    "READY_FOR_SUBMISSION": {"BLOCKED", "NEEDS_REVIEW", "SUBMITTED"},
    "SUBMITTED": {"ACKNOWLEDGED", "DISPUTED"},
    "DISPUTED": {"READY_FOR_SUBMISSION", "SUBMITTED", "ACKNOWLEDGED"},
    "ACKNOWLEDGED": {"PAID", "DISPUTED"},
    "PAID": set(),
}


def _is_overdue(inv: InvoiceCase, today: date | None = None) -> bool:
    if inv.status == "PAID" or inv.due_date is None:
        return False
    if today is None:
        today = datetime.now(timezone.utc).date()
    return inv.due_date < today


def _build_invoice_line_models(
    workspace_id: uuid.UUID,
    invoice_id: uuid.UUID,
    line_inputs: list,
    po: PurchaseOrder | None,
) -> tuple[list[InvoiceLine], Decimal, Decimal]:
    """Build InvoiceLine ORM objects and compute deterministic subtotal & tax sum."""
    po_line_ids = {l.id for l in po.lines} if po else set()
    created_lines: list[InvoiceLine] = []
    calc_subtotal = Decimal("0.00")
    calc_tax_sum = Decimal("0.00")

    for line in line_inputs:
        if line.purchase_order_line_id and po and line.purchase_order_line_id not in po_line_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"PO line {line.purchase_order_line_id} does not belong to linked PO {po.po_number}.",
            )
        qty = Decimal(str(line.quantity))
        unit_price = Decimal(str(line.unit_price))
        disc = money(line.discount_amount)
        tax_rate = money(line.tax_rate)
        line_base = money(qty * unit_price - disc)
        line_tax = money(line.tax_amount) if line.tax_amount is not None else money(line_base * tax_rate / Decimal("100"))
        line_total = money(line.line_total) if line.line_total is not None else money(line_base + line_tax)

        calc_subtotal += line_base
        calc_tax_sum += line_tax

        created_lines.append(
            InvoiceLine(
                workspace_id=workspace_id,
                invoice_id=invoice_id,
                purchase_order_line_id=line.purchase_order_line_id,
                item_code=line.item_code.strip() if line.item_code else None,
                description=line.description.strip(),
                quantity=qty,
                unit_price=money(unit_price),
                discount_amount=disc,
                tax_rate=tax_rate,
                tax_amount=line_tax,
                line_total=line_total,
            )
        )

    return created_lines, money(calc_subtotal), money(calc_tax_sum)


async def get_invoice_orm(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> InvoiceCase:
    stmt = (
        select(InvoiceCase)
        .options(
            selectinload(InvoiceCase.buyer).selectinload(BuyerProfile.requirements),
            selectinload(InvoiceCase.buyer).selectinload(BuyerProfile.document_requirements),
            selectinload(InvoiceCase.purchase_order).selectinload(PurchaseOrder.lines),
            selectinload(InvoiceCase.lines),
            selectinload(InvoiceCase.documents),
        )
        .where(InvoiceCase.workspace_id == workspace_id, InvoiceCase.id == invoice_id)
    )
    inv = (await db.execute(stmt)).scalar_one_or_none()
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice case not found")
    return inv


def to_invoice_detail(inv: InvoiceCase) -> InvoiceDetailResponse:
    docs = []
    for d in inv.documents:
        docs.append(
            {
                "id": d.id,
                "workspace_id": d.workspace_id,
                "invoice_id": d.invoice_id,
                "buyer_id": d.buyer_id,
                "document_type": d.document_type,
                "file_name": d.file_name,
                "mime_type": d.mime_type,
                "file_size": d.file_size,
                "sha256_hash": d.sha256_hash,
                "uploaded_by": d.uploaded_by,
                "created_at": d.created_at,
                "invoice_number": inv.invoice_number,
                "buyer_name": inv.buyer.name if inv.buyer else None,
            }
        )
    return InvoiceDetailResponse(
        id=inv.id,
        workspace_id=inv.workspace_id,
        buyer_id=inv.buyer_id,
        buyer_name=inv.buyer.name if inv.buyer else None,
        purchase_order_id=inv.purchase_order_id,
        po_number=inv.purchase_order.po_number if inv.purchase_order else None,
        po_reference_text=inv.po_reference_text,
        invoice_number=inv.invoice_number,
        supplier_name=inv.supplier_name,
        supplier_gstin=inv.supplier_gstin,
        invoice_date=inv.invoice_date,
        due_date=inv.due_date,
        currency=inv.currency,
        subtotal=Decimal(str(inv.subtotal)),
        discount_amount=Decimal(str(inv.discount_amount)),
        shipping_amount=Decimal(str(inv.shipping_amount)),
        other_charges=Decimal(str(inv.other_charges)),
        tax_amount=Decimal(str(inv.tax_amount)),
        total_amount=Decimal(str(inv.total_amount)),
        status=inv.status,
        submission_status=inv.submission_status,
        notes=inv.notes,
        source_document_names=inv.source_document_names,
        is_overdue=_is_overdue(inv),
        created_at=inv.created_at,
        updated_at=inv.updated_at,
        submitted_at=inv.submitted_at,
        acknowledged_at=inv.acknowledged_at,
        paid_at=inv.paid_at,
        lines=inv.lines,  # type: ignore[arg-type]
        documents=docs,  # type: ignore[arg-type]
    )


async def list_invoices(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    buyer_id: uuid.UUID | None = None,
    purchase_order_id: uuid.UUID | None = None,
    status_filter: str | None = None,
    validation_status: str | None = None,
    search: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    min_amount: Decimal | None = None,
    max_amount: Decimal | None = None,
) -> list[InvoiceSummaryResponse]:
    stmt = (
        select(InvoiceCase)
        .options(
            selectinload(InvoiceCase.buyer),
            selectinload(InvoiceCase.purchase_order),
        )
        .where(InvoiceCase.workspace_id == workspace_id)
    )
    if buyer_id:
        stmt = stmt.where(InvoiceCase.buyer_id == buyer_id)
    if purchase_order_id:
        stmt = stmt.where(InvoiceCase.purchase_order_id == purchase_order_id)
    if status_filter:
        stmt = stmt.where(InvoiceCase.status == status_filter.upper())
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            InvoiceCase.invoice_number.ilike(pattern)
            | InvoiceCase.supplier_name.ilike(pattern)
            | InvoiceCase.po_reference_text.ilike(pattern)
        )
    if date_from:
        stmt = stmt.where(InvoiceCase.invoice_date >= date_from)
    if date_to:
        stmt = stmt.where(InvoiceCase.invoice_date <= date_to)
    if min_amount is not None:
        stmt = stmt.where(InvoiceCase.total_amount >= min_amount)
    if max_amount is not None:
        stmt = stmt.where(InvoiceCase.total_amount <= max_amount)

    stmt = stmt.order_by(InvoiceCase.updated_at.desc())
    invoices = list((await db.execute(stmt)).scalars().unique().all())
    if not invoices:
        return []

    inv_ids = [inv.id for inv in invoices]
    runs_stmt = (
        select(ValidationRun)
        .options(selectinload(ValidationRun.findings))
        .where(
            ValidationRun.workspace_id == workspace_id,
            ValidationRun.invoice_id.in_(inv_ids),
        )
        .order_by(ValidationRun.run_number.desc())
    )
    latest_run_by_inv: dict[uuid.UUID, ValidationRun] = {}
    for run in (await db.execute(runs_stmt)).scalars().unique().all():
        if run.invoice_id not in latest_run_by_inv:
            latest_run_by_inv[run.invoice_id] = run

    results: list[InvoiceSummaryResponse] = []
    for inv in invoices:
        latest_run = latest_run_by_inv.get(inv.id)
        latest_val_status = latest_run.overall_status if latest_run else None
        if validation_status and (latest_val_status or "").upper() != validation_status.upper():
            continue
        open_errors = (
            sum(1 for f in latest_run.findings if f.status == "OPEN" and f.severity == "ERROR")
            if latest_run
            else 0
        )
        open_warnings = (
            sum(1 for f in latest_run.findings if f.status == "OPEN" and f.severity == "WARNING")
            if latest_run
            else 0
        )
        open_findings = sorted(
            (finding for finding in latest_run.findings if finding.status == "OPEN"),
            key=lambda finding: ({"ERROR": 0, "WARNING": 1}.get(finding.severity, 2), finding.created_at),
        ) if latest_run else []
        results.append(
            InvoiceSummaryResponse(
                id=inv.id,
                workspace_id=inv.workspace_id,
                buyer_id=inv.buyer_id,
                buyer_name=inv.buyer.name if inv.buyer else None,
                purchase_order_id=inv.purchase_order_id,
                po_number=inv.purchase_order.po_number if inv.purchase_order else None,
                po_reference_text=inv.po_reference_text,
                invoice_number=inv.invoice_number,
                supplier_name=inv.supplier_name,
                invoice_date=inv.invoice_date,
                due_date=inv.due_date,
                currency=inv.currency,
                total_amount=Decimal(str(inv.total_amount)),
                status=inv.status,
                submission_status=inv.submission_status,
                latest_validation_status=latest_val_status,
                open_error_count=open_errors,
                open_warning_count=open_warnings,
                main_open_issue=open_findings[0].title if open_findings else None,
                is_overdue=_is_overdue(inv),
                updated_at=inv.updated_at,
            )
        )
    return results


async def create_invoice(
    db: AsyncSession,
    auth: AuthContext,
    data: InvoiceCreate,
) -> InvoiceDetailResponse:
    auth.require_write_role()

    if data.idempotency_key:
        existing_idem = (
            await db.execute(
                select(InvoiceCase.id).where(
                    InvoiceCase.workspace_id == auth.workspace_id,
                    InvoiceCase.idempotency_key == data.idempotency_key,
                )
            )
        ).scalar_one_or_none()
        if existing_idem:
            return to_invoice_detail(await get_invoice_orm(db, auth.workspace_id, existing_idem))

    buyer = await get_buyer(db, auth.workspace_id, data.buyer_id)
    po: PurchaseOrder | None = None
    if data.purchase_order_id:
        po = await get_purchase_order_orm(db, auth.workspace_id, data.purchase_order_id)
        if po.buyer_id != buyer.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Purchase order {po.po_number} does not belong to buyer '{buyer.name}'.",
            )
    elif data.po_reference_text:
        norm_ref = normalize_identifier(data.po_reference_text)
        po = (
            await db.execute(
                select(PurchaseOrder)
                .options(selectinload(PurchaseOrder.lines))
                .where(
                    PurchaseOrder.workspace_id == auth.workspace_id,
                    PurchaseOrder.buyer_id == buyer.id,
                    PurchaseOrder.normalized_po_number == norm_ref,
                )
            )
        ).scalar_one_or_none()

    norm_inv_num = normalize_identifier(data.invoice_number)
    norm_sup = normalize_text(data.supplier_name)

    dup = (
        await db.execute(
            select(InvoiceCase.id).where(
                InvoiceCase.workspace_id == auth.workspace_id,
                InvoiceCase.buyer_id == buyer.id,
                InvoiceCase.normalized_invoice_number == norm_inv_num,
                InvoiceCase.normalized_supplier_name == norm_sup,
            )
        )
    ).scalar_one_or_none()
    if dup:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Duplicate invoice detected: '{data.invoice_number}' for supplier "
                f"'{data.supplier_name}' and buyer '{buyer.name}' already exists."
            ),
        )

    due_date = data.due_date or (
        data.invoice_date + timedelta(days=buyer.payment_terms_days)
    )

    inv = InvoiceCase(
        workspace_id=auth.workspace_id,
        buyer_id=buyer.id,
        purchase_order_id=po.id if po else None,
        po_reference_text=data.po_reference_text or (po.po_number if po else None),
        invoice_number=data.invoice_number.strip(),
        normalized_invoice_number=norm_inv_num,
        supplier_name=data.supplier_name.strip(),
        normalized_supplier_name=norm_sup,
        supplier_gstin=data.supplier_gstin.strip().upper() if data.supplier_gstin else None,
        invoice_date=data.invoice_date,
        due_date=due_date,
        currency=data.currency.upper(),
        discount_amount=money(data.discount_amount),
        shipping_amount=money(data.shipping_amount),
        other_charges=money(data.other_charges),
        status="DRAFT",
        submission_status="NOT_SUBMITTED",
        notes=data.notes,
        source_document_names=data.source_document_names,
        idempotency_key=data.idempotency_key,
        created_by=auth.user_id,
    )
    db.add(inv)
    await db.flush()

    line_models, calc_subtotal, calc_tax = _build_invoice_line_models(
        auth.workspace_id, inv.id, data.lines, po
    )
    for lm in line_models:
        db.add(lm)

    inv.subtotal = money(data.subtotal) if data.subtotal is not None else calc_subtotal
    inv.tax_amount = money(data.tax_amount) if data.tax_amount is not None else calc_tax
    inv.total_amount = (
        money(data.total_amount)
        if data.total_amount is not None
        else money(
            inv.subtotal
            - inv.discount_amount
            + inv.shipping_amount
            + inv.other_charges
            + inv.tax_amount
        )
    )

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="INVOICE",
        entity_id=inv.id,
        action="INVOICE_CREATED",
        description=f"Created invoice case {inv.invoice_number} for '{buyer.name}' ({inv.currency} {inv.total_amount}).",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
        metadata={"via": auth.auth_method, "po_number": po.po_number if po else None},
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate invoice number or idempotency conflict.",
        ) from exc

    return to_invoice_detail(await get_invoice_orm(db, auth.workspace_id, inv.id))


async def update_invoice(
    db: AsyncSession,
    auth: AuthContext,
    invoice_id: uuid.UUID,
    data: InvoiceUpdate,
) -> InvoiceDetailResponse:
    auth.require_write_role()
    inv = await get_invoice_orm(db, auth.workspace_id, invoice_id)
    if inv.status in {"SUBMITTED", "ACKNOWLEDGED", "PAID"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot edit invoice while in '{inv.status}' status.",
        )

    updates = data.model_dump(exclude_unset=True, exclude={"lines"})
    original = {key: getattr(inv, key) for key in updates}

    po = inv.purchase_order
    if "purchase_order_id" in updates:
        if updates["purchase_order_id"] is None:
            po = None
            inv.purchase_order_id = None
        else:
            po = await get_purchase_order_orm(db, auth.workspace_id, updates["purchase_order_id"])
            if po.buyer_id != inv.buyer_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Purchase order belongs to a different buyer.",
                )
            inv.purchase_order_id = po.id
            inv.po_reference_text = po.po_number
    elif "po_reference_text" in updates:
        raw_ref = updates["po_reference_text"]
        if raw_ref and str(raw_ref).strip():
            norm_ref = normalize_identifier(str(raw_ref))
            matched_po = (
                await db.execute(
                    select(PurchaseOrder)
                    .options(selectinload(PurchaseOrder.lines))
                    .where(
                        PurchaseOrder.workspace_id == auth.workspace_id,
                        PurchaseOrder.buyer_id == inv.buyer_id,
                        PurchaseOrder.normalized_po_number == norm_ref,
                    )
                )
            ).scalar_one_or_none()
            po = matched_po
            inv.purchase_order_id = matched_po.id if matched_po else None
        else:
            po = None
            inv.purchase_order_id = None

    valid_po_line_ids = {l.id for l in po.lines} if po else set()
    if data.lines is None and ("purchase_order_id" in updates or "po_reference_text" in updates):
        for existing_line in inv.lines:
            if existing_line.purchase_order_line_id and existing_line.purchase_order_line_id not in valid_po_line_ids:
                existing_line.purchase_order_line_id = None

    for field, value in updates.items():
        if field in {"purchase_order_id"}:
            continue
        if field == "invoice_number" and value is not None:
            inv.invoice_number = value.strip()
            inv.normalized_invoice_number = normalize_identifier(value)
        elif field == "supplier_name" and value is not None:
            inv.supplier_name = value.strip()
            inv.normalized_supplier_name = normalize_text(value)
        elif field == "supplier_gstin":
            inv.supplier_gstin = value.strip().upper() if value else None
        elif field == "currency" and value is not None:
            inv.currency = value.upper()
        elif field in {"discount_amount", "shipping_amount", "other_charges", "subtotal", "tax_amount", "total_amount"} and value is not None:
            setattr(inv, field, money(value))
        else:
            setattr(inv, field, value)

    if data.lines is not None:
        if "purchase_order_id" in updates or "po_reference_text" in updates:
            for line_input in data.lines:
                if line_input.purchase_order_line_id and line_input.purchase_order_line_id not in valid_po_line_ids:
                    line_input.purchase_order_line_id = None
        for old_line in list(inv.lines):
            await db.delete(old_line)
        await db.flush()
        new_lines, calc_subtotal, calc_tax = _build_invoice_line_models(
            auth.workspace_id, inv.id, data.lines, po
        )
        for lm in new_lines:
            db.add(lm)
        if "subtotal" not in updates or updates.get("subtotal") is None:
            inv.subtotal = calc_subtotal
        if "tax_amount" not in updates or updates.get("tax_amount") is None:
            inv.tax_amount = calc_tax
        if "total_amount" not in updates or updates.get("total_amount") is None:
            inv.total_amount = money(
                Decimal(str(inv.subtotal))
                - Decimal(str(inv.discount_amount))
                + Decimal(str(inv.shipping_amount))
                + Decimal(str(inv.other_charges))
                + Decimal(str(inv.tax_amount))
            )
    elif any(k in updates for k in ("subtotal", "discount_amount", "shipping_amount", "other_charges", "tax_amount")) and "total_amount" not in updates:
        inv.total_amount = money(
            Decimal(str(inv.subtotal))
            - Decimal(str(inv.discount_amount))
            + Decimal(str(inv.shipping_amount))
            + Decimal(str(inv.other_charges))
            + Decimal(str(inv.tax_amount))
        )

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="INVOICE",
        entity_id=inv.id,
        action="INVOICE_UPDATED",
        description=f"Updated invoice case {inv.invoice_number}.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
        metadata={
            "updated_fields": list(updates.keys()),
            "lines_updated": data.lines is not None,
            "previous": jsonable_encoder(original),
            "updated": jsonable_encoder({key: getattr(inv, key) for key in updates}),
        },
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Invoice number conflicts with an existing invoice for this buyer and supplier.",
        ) from exc

    return to_invoice_detail(await get_invoice_orm(db, auth.workspace_id, inv.id))


async def run_validation(
    db: AsyncSession,
    auth: AuthContext,
    invoice_id: uuid.UUID,
) -> ValidationRun:
    auth.require_write_role()
    inv = await get_invoice_orm(db, auth.workspace_id, invoice_id)
    buyer = inv.buyer
    po = inv.purchase_order

    grns: list[GoodsReceipt] = []
    if po is not None:
        grn_stmt = (
            select(GoodsReceipt)
            .options(selectinload(GoodsReceipt.lines))
            .where(
                GoodsReceipt.workspace_id == auth.workspace_id,
                GoodsReceipt.purchase_order_id == po.id,
            )
        )
        grns = list((await db.execute(grn_stmt)).scalars().unique().all())

    previously_billed_by_po_line = await billed_by_line(
        db, auth.workspace_id, [line.id for line in po.lines] if po else [],
        excluding_invoice=inv.id,
    )

    dup_id = (
        await db.execute(
            select(InvoiceCase.id).where(
                InvoiceCase.workspace_id == auth.workspace_id,
                InvoiceCase.buyer_id == inv.buyer_id,
                InvoiceCase.normalized_invoice_number == inv.normalized_invoice_number,
                InvoiceCase.normalized_supplier_name == inv.normalized_supplier_name,
                InvoiceCase.id != inv.id,
            )
        )
    ).scalar_one_or_none()

    started_at = datetime.now(timezone.utc)
    outcome = evaluate_invoice_validation(
        invoice=inv,
        buyer=buyer,
        buyer_req=buyer.requirements,
        buyer_doc_reqs=buyer.document_requirements,
        po=po,
        grns=grns,
        documents=inv.documents,
        previously_billed_by_po_line=previously_billed_by_po_line,
        duplicate_exists=dup_id is not None,
    )
    completed_at = datetime.now(timezone.utc)

    # Persist matched PO line links on invoice lines when deterministic match succeeds
    for inv_line in inv.lines:
        if inv_line.id in outcome.line_matches and not inv_line.purchase_order_line_id:
            inv_line.purchase_order_line_id = outcome.line_matches[inv_line.id]

    last_run_num = (
        await db.execute(
            select(func.coalesce(func.max(ValidationRun.run_number), 0)).where(
                ValidationRun.workspace_id == auth.workspace_id,
                ValidationRun.invoice_id == inv.id,
            )
        )
    ).scalar_one()

    run = ValidationRun(
        workspace_id=auth.workspace_id,
        invoice_id=inv.id,
        run_number=int(last_run_num) + 1,
        overall_status=outcome.overall_status,
        total_checks=outcome.total_checks,
        passed_checks=outcome.passed_checks,
        failed_checks=outcome.failed_checks,
        warning_checks=outcome.warning_checks,
        check_results=outcome.check_results,
        started_at=started_at,
        completed_at=completed_at,
        created_by=auth.user_id,
    )
    db.add(run)
    await db.flush()

    for cf in outcome.findings:
        db.add(
            ValidationFinding(
                workspace_id=auth.workspace_id,
                validation_run_id=run.id,
                invoice_id=inv.id,
                finding_code=cf.finding_code,
                category=cf.category,
                severity=cf.severity,
                title=cf.title,
                description=cf.description,
                field_name=cf.field_name,
                expected_value=cf.expected_value,
                actual_value=cf.actual_value,
                status="OPEN",
            )
        )

    if inv.status in PRE_SUBMISSION_STATUSES:
        inv.status = outcome.overall_status
        inv.submission_status = (
            "READY" if outcome.overall_status == "READY_FOR_SUBMISSION" else "NOT_SUBMITTED"
        )

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="INVOICE",
        entity_id=inv.id,
        action="VALIDATION_RUN",
        description=(
            f"Validation run #{run.run_number} for {inv.invoice_number}: "
            f"{run.overall_status} ({run.passed_checks}/{run.total_checks} checks passed)."
        ),
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
        metadata={
            "run_id": str(run.id),
            "overall_status": run.overall_status,
            "failed_checks": run.failed_checks,
            "warning_checks": run.warning_checks,
        },
    )
    await db.commit()

    loaded_run = (
        await db.execute(
            select(ValidationRun)
            .options(
                selectinload(ValidationRun.findings).selectinload(ValidationFinding.resolutions)
            )
            .where(ValidationRun.id == run.id)
        )
    ).scalar_one()
    return loaded_run


async def list_validation_runs(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> list[ValidationRun]:
    await get_invoice_orm(db, workspace_id, invoice_id)
    stmt = (
        select(ValidationRun)
        .options(selectinload(ValidationRun.findings).selectinload(ValidationFinding.resolutions))
        .where(
            ValidationRun.workspace_id == workspace_id,
            ValidationRun.invoice_id == invoice_id,
        )
        .order_by(desc(ValidationRun.run_number))
    )
    return list((await db.execute(stmt)).scalars().unique().all())


async def list_latest_findings(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> list[ValidationFinding]:
    runs = await list_validation_runs(db, workspace_id, invoice_id)
    if not runs:
        return []
    return list(runs[0].findings)


async def _recompute_invoice_status_from_latest_run(
    db: AsyncSession,
    inv: InvoiceCase,
) -> None:
    latest_run = (
        await db.execute(
            select(ValidationRun)
            .options(selectinload(ValidationRun.findings))
            .where(
                ValidationRun.workspace_id == inv.workspace_id,
                ValidationRun.invoice_id == inv.id,
            )
            .order_by(desc(ValidationRun.run_number))
            .limit(1)
        )
    ).scalar_one_or_none()
    if latest_run is None:
        return

    open_errors = sum(
        1 for f in latest_run.findings if f.status == "OPEN" and f.severity == "ERROR"
    )
    open_warnings = sum(
        1 for f in latest_run.findings if f.status == "OPEN" and f.severity == "WARNING"
    )
    if open_errors > 0:
        new_overall = "BLOCKED"
    elif open_warnings > 0:
        new_overall = "NEEDS_REVIEW"
    else:
        new_overall = "READY_FOR_SUBMISSION"

    latest_run.overall_status = new_overall
    if inv.status in PRE_SUBMISSION_STATUSES:
        inv.status = new_overall
        inv.submission_status = "READY" if new_overall == "READY_FOR_SUBMISSION" else "NOT_SUBMITTED"


async def resolve_or_waive_finding(
    db: AsyncSession,
    auth: AuthContext,
    invoice_id: uuid.UUID,
    finding_id: uuid.UUID,
    *,
    action_type: str,  # "FIXED" | "WAIVED" | "DISMISSED"
    reason: str,
) -> ValidationFinding:
    auth.require_write_role()
    inv = await get_invoice_orm(db, auth.workspace_id, invoice_id)
    finding = (
        await db.execute(
            select(ValidationFinding)
            .options(selectinload(ValidationFinding.resolutions))
            .where(
                ValidationFinding.workspace_id == auth.workspace_id,
                ValidationFinding.invoice_id == invoice_id,
                ValidationFinding.id == finding_id,
            )
        )
    ).scalar_one_or_none()
    if finding is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Validation finding not found")

    if finding.status != "OPEN":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Finding is already marked '{finding.status}'.",
        )

    latest_run_id = (
        await db.execute(
            select(ValidationRun.id)
            .where(
                ValidationRun.workspace_id == auth.workspace_id,
                ValidationRun.invoice_id == invoice_id,
            )
            .order_by(ValidationRun.run_number.desc(), ValidationRun.completed_at.desc(), ValidationRun.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if latest_run_id != finding.validation_run_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This finding has been superseded by a newer validation run.",
        )

    if not reason or not reason.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A non-empty resolution reason is required.",
        )

    if action_type == "WAIVED":
        if finding.severity == "ERROR":
            auth.require_critical_waiver_role()
        finding.status = "WAIVED"
        activity_action = "FINDING_WAIVED"
    elif action_type == "DISMISSED":
        finding.status = "DISMISSED"
        activity_action = "FINDING_DISMISSED"
    else:
        finding.status = "RESOLVED"
        activity_action = "FINDING_RESOLVED"

    resolution = FindingResolution(
        workspace_id=auth.workspace_id,
        finding_id=finding.id,
        resolution_type=action_type,
        resolution_reason=reason.strip(),
        resolved_by=auth.user_id,
    )
    db.add(resolution)
    await db.flush()

    await _recompute_invoice_status_from_latest_run(db, inv)

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="INVOICE",
        entity_id=inv.id,
        action=activity_action,
        description=f"{action_type} finding '{finding.title}' on {inv.invoice_number}: {reason.strip()}",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
        metadata={"finding_id": str(finding.id), "finding_code": finding.finding_code},
    )
    await db.commit()

    return (
        await db.execute(
            select(ValidationFinding)
            .options(selectinload(ValidationFinding.resolutions))
            .where(ValidationFinding.id == finding.id)
        )
    ).scalar_one()


async def get_submission_checklist(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> SubmissionChecklistResponse:
    inv = await get_invoice_orm(db, workspace_id, invoice_id)
    buyer_req = inv.buyer.requirements
    doc_reqs = inv.buyer.document_requirements

    required_map: dict[str, bool] = {}
    if buyer_req:
        if buyer_req.requires_delivery_proof:
            required_map["DELIVERY_PROOF"] = True
        if buyer_req.requires_quality_certificate:
            required_map["QUALITY_CERTIFICATE"] = True
        if buyer_req.requires_signed_invoice:
            required_map["SIGNED_INVOICE"] = True
    for dr in doc_reqs:
        required_map[dr.document_type.upper()] = dr.is_required

    docs_by_type: dict[str, list[str]] = {}
    for d in inv.documents:
        docs_by_type.setdefault(d.document_type.upper(), []).append(d.file_name)

    all_doc_types = sorted(set(required_map.keys()) | set(docs_by_type.keys()))
    checklist_items: list[SubmissionChecklistItem] = []
    completed_docs: list[str] = []
    missing_docs: list[str] = []

    for dtype in all_doc_types:
        is_req = required_map.get(dtype, False)
        files = docs_by_type.get(dtype, [])
        uploaded = len(files) > 0
        checklist_items.append(
            SubmissionChecklistItem(
                document_type=dtype,
                required=is_req,
                uploaded=uploaded,
                matching_files=files,
            )
        )
        if uploaded:
            completed_docs.append(dtype)
        elif is_req:
            missing_docs.append(dtype)

    latest_findings = await list_latest_findings(db, workspace_id, invoice_id)
    blockers = [f for f in latest_findings if f.status == "OPEN" and f.severity == "ERROR"]
    warnings = [f for f in latest_findings if f.status == "OPEN" and f.severity == "WARNING"]

    is_ready = (
        len(blockers) == 0
        and len(warnings) == 0
        and len(missing_docs) == 0
        and inv.status in {"READY_FOR_SUBMISSION", "SUBMITTED", "ACKNOWLEDGED", "PAID"}
    )

    return SubmissionChecklistResponse(
        invoice_id=inv.id,
        invoice_number=inv.invoice_number,
        readiness_status=inv.status,
        required_documents=checklist_items,
        completed_documents=completed_docs,
        missing_documents=missing_docs,
        claude_supplied_source_document_names=inv.source_document_names or [],
        outstanding_blockers=blockers,  # type: ignore[arg-type]
        remaining_warnings=warnings,  # type: ignore[arg-type]
        is_ready_for_submission=is_ready,
    )


async def transition_invoice_status(
    db: AsyncSession,
    auth: AuthContext,
    invoice_id: uuid.UUID,
    target_status: str,
    note: str | None = None,
) -> InvoiceDetailResponse:
    auth.require_write_role()
    inv = await get_invoice_orm(db, auth.workspace_id, invoice_id)
    target = target_status.upper()

    if target == "READY_FOR_SUBMISSION":
        runs = await list_validation_runs(db, auth.workspace_id, invoice_id)
        if not runs:
            await run_validation(db, auth, invoice_id)
            inv = await get_invoice_orm(db, auth.workspace_id, invoice_id)
            runs = await list_validation_runs(db, auth.workspace_id, invoice_id)
        latest = runs[0]
        open_errors = [f for f in latest.findings if f.status == "OPEN" and f.severity == "ERROR"]
        open_warnings = [f for f in latest.findings if f.status == "OPEN" and f.severity == "WARNING"]
        if open_errors or open_warnings:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Cannot mark ready for submission: {len(open_errors)} blocking error(s) "
                    f"and {len(open_warnings)} unresolved warning(s) remain."
                ),
            )
        if inv.status == "READY_FOR_SUBMISSION":
            return to_invoice_detail(inv)

    if target not in ALLOWED_STATUS_TRANSITIONS.get(inv.status, set()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid status transition from '{inv.status}' to '{target}'.",
        )

    previous = inv.status
    inv.status = target
    now = datetime.now(timezone.utc)
    if target == "READY_FOR_SUBMISSION":
        inv.submission_status = "READY"
    elif target == "SUBMITTED":
        inv.submission_status = "SUBMITTED"
        inv.submitted_at = now
    elif target == "ACKNOWLEDGED":
        inv.submission_status = "ACKNOWLEDGED"
        inv.acknowledged_at = now
    elif target == "DISPUTED":
        inv.submission_status = "DISPUTED"
    elif target == "PAID":
        inv.submission_status = "PAID"
        inv.paid_at = now

    desc = f"Transitioned invoice {inv.invoice_number} from {previous} to {target}."
    if note:
        desc += f" Note: {note.strip()}"

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="INVOICE",
        entity_id=inv.id,
        action=f"STATUS_{target}",
        description=desc,
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
        metadata={"from": previous, "to": target, "note": note},
    )
    await db.commit()
    return to_invoice_detail(await get_invoice_orm(db, auth.workspace_id, inv.id))


async def get_latest_certificate(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> dict | None:
    await get_invoice_orm(db, workspace_id, invoice_id)
    cert = (
        await db.execute(
            select(ReadinessCertificate)
            .where(
                ReadinessCertificate.workspace_id == workspace_id,
                ReadinessCertificate.invoice_id == invoice_id,
            )
            .order_by(desc(ReadinessCertificate.issued_at))
            .limit(1)
        )
    ).scalar_one_or_none()
    if cert is None:
        return None
    return {
        "id": str(cert.id),
        "certificate_code": cert.certificate_code,
        "invoice_id": str(cert.invoice_id),
        "validation_run_id": str(cert.validation_run_id),
        "overall_readiness": cert.overall_readiness,
        "rule_config_version": cert.rule_config_version,
        "passed_checks": cert.passed_checks,
        "failed_checks": cert.failed_checks,
        "warning_checks": cert.warning_checks,
        "documents_verified": cert.documents_verified,
        "issued_at": cert.issued_at.isoformat(),
    }


async def issue_readiness_certificate(
    db: AsyncSession,
    auth: AuthContext,
    invoice_id: uuid.UUID,
) -> dict:
    auth.require_write_role()
    inv = await get_invoice_orm(db, auth.workspace_id, invoice_id)
    runs = await list_validation_runs(db, auth.workspace_id, invoice_id)
    if not runs:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Run deterministic validation before issuing a readiness certificate.",
        )
    latest = runs[0]
    open_errors = [f for f in latest.findings if f.status == "OPEN" and f.severity == "ERROR"]
    if latest.overall_status != "READY_FOR_SUBMISSION" or open_errors:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Readiness certificate can only be issued when all mandatory blocking checks pass.",
        )

    rule_ver = (
        await db.execute(
            select(func.coalesce(func.max(BuyerRuleVersion.version_number), 1)).where(
                BuyerRuleVersion.workspace_id == auth.workspace_id,
                BuyerRuleVersion.buyer_id == inv.buyer_id,
            )
        )
    ).scalar_one()

    cert = ReadinessCertificate(
        workspace_id=auth.workspace_id,
        invoice_id=inv.id,
        validation_run_id=latest.id,
        certificate_code=f"FP-CERT-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{str(inv.id)[:6].upper()}-R{latest.run_number}-{secrets.token_hex(2).upper()}",
        overall_readiness=latest.overall_status,
        rule_config_version=int(rule_ver),
        passed_checks=latest.passed_checks,
        failed_checks=latest.failed_checks,
        warning_checks=latest.warning_checks,
        documents_verified=[f"{d.document_type}: {d.file_name}" for d in inv.documents],
        issued_by=auth.user_id,
    )
    db.add(cert)
    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="INVOICE",
        entity_id=inv.id,
        action="READINESS_CERTIFIED",
        description=f"Issued Readiness Certificate {cert.certificate_code} for {inv.invoice_number}.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
        metadata={"certificate_code": cert.certificate_code, "run_id": str(latest.id)},
    )
    await db.commit()
    return await get_latest_certificate(db, auth.workspace_id, invoice_id)  # type: ignore[return-value]


async def compare_validation_runs(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> dict:
    runs = await list_validation_runs(db, workspace_id, invoice_id)
    if len(runs) < 2:
        return {"has_comparison": False, "latest_run_number": runs[0].run_number if runs else None}
    latest, prev = runs[0], runs[1]
    latest_codes = {f.finding_code: f for f in latest.findings}
    prev_codes = {f.finding_code: f for f in prev.findings}

    resolved_codes = [
        {"finding_code": code, "title": prev_codes[code].title}
        for code in sorted(set(prev_codes.keys()) - set(latest_codes.keys()))
    ]
    new_codes = [
        {"finding_code": code, "title": latest_codes[code].title, "severity": latest_codes[code].severity}
        for code in sorted(set(latest_codes.keys()) - set(prev_codes.keys()))
    ]
    persisting_codes = [
        {"finding_code": code, "title": latest_codes[code].title, "severity": latest_codes[code].severity}
        for code in sorted(set(latest_codes.keys()) & set(prev_codes.keys()))
    ]
    return {
        "has_comparison": True,
        "previous_run_number": prev.run_number,
        "previous_status": prev.overall_status,
        "latest_run_number": latest.run_number,
        "latest_status": latest.overall_status,
        "resolved_since_previous": resolved_codes,
        "new_findings": new_codes,
        "persisting_findings": persisting_codes,
    }



async def get_invoice_po_match(
    db: AsyncSession, workspace_id: uuid.UUID, invoice_id: uuid.UUID,
) -> dict:
    invoice = await get_invoice_orm(db, workspace_id, invoice_id)
    po = invoice.purchase_order
    if not po:
        return {"order": None, "lines": []}
    billed = await billed_by_line(db, workspace_id, [line.id for line in po.lines], excluding_invoice=invoice.id)
    matches = [(line, *match_po_line(line, po.lines)) for line in invoice.lines]
    current: dict[uuid.UUID, Decimal] = {}
    for line, po_line, _ in matches:
        if po_line:
            current[po_line.id] = current.get(po_line.id, Decimal("0")) + line.quantity
    rows = []
    for line, po_line, issue in matches:
        available = max(Decimal("0"), po_line.ordered_quantity - billed.get(po_line.id, Decimal("0"))) if po_line else None
        rows.append({
            "id": line.id, "description": line.description, "invoice_quantity": line.quantity,
            "invoice_price": line.unit_price, "ordered_price": po_line.unit_price if po_line else None,
            "remaining": available,
            "price_diff": line.unit_price - po_line.unit_price if po_line and invoice.currency == po.currency else None,
            "quantity_diff": current[po_line.id] - available if po_line and available is not None else None,
            "match_error": issue,
        })
    return {"order": {"id": po.id, "number": po.po_number, "currency": po.currency}, "lines": rows}
