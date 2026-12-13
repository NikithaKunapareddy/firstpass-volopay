import uuid
from decimal import Decimal
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.invoice import InvoiceCase, InvoiceLine
from app.models.purchase_order import (
    GoodsReceipt,
    GoodsReceiptLine,
    PurchaseOrder,
    PurchaseOrderLine,
)
from app.schemas.purchase_order import (
    GoodsReceiptCreate,
    PurchaseOrderCreate,
    PurchaseOrderLineResponse,
    PurchaseOrderResponse,
    PurchaseOrderUpdate,
)
from app.security.auth import AuthContext
from app.services.activity_service import record_activity
from app.services.buyer_service import get_buyer
from app.validators.helpers import money, normalize_identifier

BILLED_STATUSES = {"READY_FOR_SUBMISSION", "SUBMITTED", "ACKNOWLEDGED", "PAID"}


async def billed_by_line(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    line_ids: list[uuid.UUID],
    *,
    excluding_invoice: uuid.UUID | None = None,
) -> dict[uuid.UUID, Decimal]:
    if not line_ids:
        return {}
    stmt = (
        select(InvoiceLine.purchase_order_line_id, func.sum(InvoiceLine.quantity))
        .join(InvoiceCase, InvoiceCase.id == InvoiceLine.invoice_id)
        .where(
            InvoiceCase.workspace_id == workspace_id,
            InvoiceLine.purchase_order_line_id.in_(line_ids),
            InvoiceCase.status.in_(BILLED_STATUSES),
        )
        .group_by(InvoiceLine.purchase_order_line_id)
    )
    if excluding_invoice:
        stmt = stmt.where(InvoiceCase.id != excluding_invoice)
    return {line_id: Decimal(str(quantity)) for line_id, quantity in (await db.execute(stmt)).all()}


async def _compute_po_metrics(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    po: PurchaseOrder,
) -> PurchaseOrderResponse:
    line_ids = [line.id for line in po.lines]
    billed_map = await billed_by_line(db, workspace_id, line_ids)
    accepted_grn_map: dict[uuid.UUID, Decimal] = {}
    for grn in po.goods_receipts:
        for grn_line in grn.lines:
            accepted_grn_map[grn_line.purchase_order_line_id] = (
                accepted_grn_map.get(grn_line.purchase_order_line_id, Decimal("0"))
                + grn_line.accepted_quantity
            )

    total_amount = Decimal("0.00")
    line_responses: list[PurchaseOrderLineResponse] = []
    for line in po.lines:
        base = money(Decimal(str(line.ordered_quantity)) * Decimal(str(line.unit_price)) - Decimal(str(line.discount_amount)))
        tax = money(base * Decimal(str(line.tax_rate)) / Decimal("100"))
        line_total = money(base + tax)
        total_amount += line_total

        billed_qty = billed_map.get(line.id, Decimal("0.0000"))
        remaining_qty = max(Decimal("0.0000"), Decimal(str(line.ordered_quantity)) - billed_qty)
        line_responses.append(
            PurchaseOrderLineResponse(
                id=line.id,
                purchase_order_id=line.purchase_order_id,
                item_code=line.item_code,
                description=line.description,
                ordered_quantity=Decimal(str(line.ordered_quantity)),
                unit_price=Decimal(str(line.unit_price)),
                tax_rate=Decimal(str(line.tax_rate)),
                discount_amount=Decimal(str(line.discount_amount)),
                line_total=line_total,
                billed_quantity=billed_qty,
                remaining_quantity=remaining_qty,
                accepted_grn_quantity=accepted_grn_map.get(line.id),
            )
        )

    return PurchaseOrderResponse(
        id=po.id,
        workspace_id=po.workspace_id,
        buyer_id=po.buyer_id,
        buyer_name=po.buyer.name if po.buyer else None,
        po_number=po.po_number,
        po_date=po.po_date,
        valid_until=po.valid_until,
        currency=po.currency,
        payment_terms_days=po.payment_terms_days,
        status=po.status,
        notes=po.notes,
        total_amount=money(total_amount),
        created_at=po.created_at,
        updated_at=po.updated_at,
        lines=line_responses,
        goods_receipts=po.goods_receipts,  # type: ignore[arg-type]
    )


async def list_purchase_orders(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    buyer_id: uuid.UUID | None = None,
    status_filter: str | None = None,
    search: str | None = None,
) -> list[PurchaseOrderResponse]:
    stmt = (
        select(PurchaseOrder)
        .options(
            selectinload(PurchaseOrder.buyer),
            selectinload(PurchaseOrder.lines),
            selectinload(PurchaseOrder.goods_receipts).selectinload(GoodsReceipt.lines),
        )
        .where(PurchaseOrder.workspace_id == workspace_id)
    )
    if buyer_id:
        stmt = stmt.where(PurchaseOrder.buyer_id == buyer_id)
    if status_filter:
        stmt = stmt.where(PurchaseOrder.status == status_filter.upper())
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(PurchaseOrder.po_number.ilike(pattern))
    stmt = stmt.order_by(PurchaseOrder.po_date.desc(), PurchaseOrder.created_at.desc())
    pos = list((await db.execute(stmt)).scalars().unique().all())
    return [await _compute_po_metrics(db, workspace_id, po) for po in pos]


async def get_purchase_order_orm(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    po_id: uuid.UUID,
) -> PurchaseOrder:
    stmt = (
        select(PurchaseOrder)
        .options(
            selectinload(PurchaseOrder.buyer),
            selectinload(PurchaseOrder.lines),
            selectinload(PurchaseOrder.goods_receipts).selectinload(GoodsReceipt.lines),
        )
        .where(PurchaseOrder.workspace_id == workspace_id, PurchaseOrder.id == po_id)
    )
    po = (await db.execute(stmt)).scalar_one_or_none()
    if po is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase order not found")
    return po


async def get_purchase_order(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    po_id: uuid.UUID,
) -> PurchaseOrderResponse:
    po = await get_purchase_order_orm(db, workspace_id, po_id)
    return await _compute_po_metrics(db, workspace_id, po)


async def create_purchase_order(
    db: AsyncSession,
    auth: AuthContext,
    data: PurchaseOrderCreate,
) -> PurchaseOrderResponse:
    auth.require_write_role()
    buyer = await get_buyer(db, auth.workspace_id, data.buyer_id)
    norm_po = normalize_identifier(data.po_number)
    existing = (
        await db.execute(
            select(PurchaseOrder.id).where(
                PurchaseOrder.workspace_id == auth.workspace_id,
                PurchaseOrder.buyer_id == buyer.id,
                PurchaseOrder.normalized_po_number == norm_po,
            )
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Purchase order '{data.po_number}' already exists for buyer '{buyer.name}'.",
        )

    po = PurchaseOrder(
        workspace_id=auth.workspace_id,
        buyer_id=buyer.id,
        po_number=data.po_number.strip(),
        normalized_po_number=norm_po,
        po_date=data.po_date,
        valid_until=data.valid_until,
        currency=data.currency.upper(),
        payment_terms_days=data.payment_terms_days,
        status=data.status.upper(),
        notes=data.notes,
    )
    db.add(po)
    await db.flush()

    for line in data.lines:
        db.add(
            PurchaseOrderLine(
                workspace_id=auth.workspace_id,
                purchase_order_id=po.id,
                item_code=line.item_code.strip() if line.item_code else None,
                description=line.description.strip(),
                ordered_quantity=line.ordered_quantity,
                unit_price=money(line.unit_price),
                tax_rate=money(line.tax_rate),
                discount_amount=money(line.discount_amount),
            )
        )

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="PURCHASE_ORDER",
        entity_id=po.id,
        action="PO_CREATED",
        description=f"Registered purchase order {po.po_number} for '{buyer.name}'.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
    )
    await db.commit()
    return await get_purchase_order(db, auth.workspace_id, po.id)


async def update_purchase_order(
    db: AsyncSession,
    auth: AuthContext,
    po_id: uuid.UUID,
    data: PurchaseOrderUpdate,
) -> PurchaseOrderResponse:
    auth.require_write_role()
    po = await get_purchase_order_orm(db, auth.workspace_id, po_id)
    updates = data.model_dump(exclude_unset=True, exclude={"lines"})
    if "po_number" in updates and updates["po_number"] is not None:
        new_norm = normalize_identifier(updates["po_number"])
        dup_po = (
            await db.execute(
                select(PurchaseOrder.id).where(
                    PurchaseOrder.workspace_id == auth.workspace_id,
                    PurchaseOrder.buyer_id == po.buyer_id,
                    PurchaseOrder.normalized_po_number == new_norm,
                    PurchaseOrder.id != po.id,
                )
            )
        ).scalar_one_or_none()
        if dup_po:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Purchase order '{updates['po_number']}' already exists for this buyer.",
            )

    for field, value in updates.items():
        if field == "po_number" and value is not None:
            po.po_number = value.strip()
            po.normalized_po_number = normalize_identifier(value)
        elif field == "currency" and value is not None:
            po.currency = value.upper()
        elif field == "status" and value is not None:
            po.status = value.upper()
        else:
            setattr(po, field, value)

    if data.lines is not None:
        for existing_line in list(po.lines):
            await db.delete(existing_line)
        try:
            await db.flush()
        except IntegrityError as exc:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot replace purchase order lines that already have Goods Receipts recorded.",
            ) from exc
        for line in data.lines:
            db.add(
                PurchaseOrderLine(
                    workspace_id=auth.workspace_id,
                    purchase_order_id=po.id,
                    item_code=line.item_code.strip() if line.item_code else None,
                    description=line.description.strip(),
                    ordered_quantity=line.ordered_quantity,
                    unit_price=money(line.unit_price),
                    tax_rate=money(line.tax_rate),
                    discount_amount=money(line.discount_amount),
                )
            )

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="PURCHASE_ORDER",
        entity_id=po.id,
        action="PO_UPDATED",
        description=f"Updated purchase order {po.po_number}.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Purchase order update conflicts with an existing record.",
        ) from exc
    return await get_purchase_order(db, auth.workspace_id, po.id)


async def create_goods_receipt(
    db: AsyncSession,
    auth: AuthContext,
    po_id: uuid.UUID,
    data: GoodsReceiptCreate,
) -> PurchaseOrderResponse:
    auth.require_write_role()
    po = await get_purchase_order_orm(db, auth.workspace_id, po_id)
    if po.status == "CANCELLED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot record a Goods Receipt for cancelled purchase order {po.po_number}.",
        )
    po_line_ids = {line.id for line in po.lines}
    for line in data.lines:
        if line.purchase_order_line_id not in po_line_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"PO line {line.purchase_order_line_id} does not belong to PO {po.po_number}.",
            )
        if line.accepted_quantity + line.rejected_quantity > line.received_quantity:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Accepted plus rejected quantity cannot exceed received quantity.",
            )

    grn_num = data.grn_number.strip()
    existing_grn = (
        await db.execute(
            select(GoodsReceipt.id).where(
                GoodsReceipt.workspace_id == auth.workspace_id,
                GoodsReceipt.grn_number == grn_num,
            )
        )
    ).scalar_one_or_none()
    if existing_grn:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Goods Receipt '{grn_num}' already exists in this workspace.",
        )

    grn = GoodsReceipt(
        workspace_id=auth.workspace_id,
        buyer_id=po.buyer_id,
        purchase_order_id=po.id,
        grn_number=grn_num,
        received_date=data.received_date,
        status=data.status.upper(),
        notes=data.notes,
    )
    db.add(grn)
    await db.flush()
    for line in data.lines:
        db.add(
            GoodsReceiptLine(
                workspace_id=auth.workspace_id,
                goods_receipt_id=grn.id,
                purchase_order_line_id=line.purchase_order_line_id,
                received_quantity=line.received_quantity,
                accepted_quantity=line.accepted_quantity,
                rejected_quantity=line.rejected_quantity,
            )
        )

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="PURCHASE_ORDER",
        entity_id=po.id,
        action="GRN_RECORDED",
        description=f"Recorded Goods Receipt {grn.grn_number} for PO {po.po_number}.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Goods Receipt '{grn_num}' already exists in this workspace.",
        ) from exc
    return await get_purchase_order(db, auth.workspace_id, po.id)
