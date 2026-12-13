import uuid

from datetime import date, datetime, timezone
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.dependencies import get_current_auth
from app.models.audit import ActivityEvent
from app.models.buyer import BuyerProfile
from app.models.invoice import InvoiceCase
from app.models.purchase_order import PurchaseOrder
from app.models.validation import ValidationFinding, ValidationRun
from app.models.workspace import WorkspaceMember
from app.security.auth import AuthContext
from app.services.activity_service import record_activity
from app.services.report_service import get_financial_analytics

router = APIRouter(tags=["enterprise"])


def latest_validation_ids(workspace_id: uuid.UUID):
    latest = select(
        ValidationRun.id,
        func.row_number().over(
            partition_by=ValidationRun.invoice_id,
            order_by=(ValidationRun.run_number.desc(), ValidationRun.completed_at.desc(), ValidationRun.id.desc()),
        ).label("rank"),
    ).where(ValidationRun.workspace_id == workspace_id).subquery()
    return select(latest.c.id).where(latest.c.rank == 1)



@router.get("/api/v1/search")
async def global_search(
    q: str = Query(default="", max_length=100),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    term = q.strip()
    pattern = f"%{term}%" if term else "%"

    inv_stmt = (
        select(InvoiceCase)
        .options(selectinload(InvoiceCase.buyer))
        .where(InvoiceCase.workspace_id == auth.workspace_id)
    )
    if term:
        inv_stmt = inv_stmt.where(
            InvoiceCase.invoice_number.ilike(pattern) | InvoiceCase.supplier_name.ilike(pattern)
        )
    invoices = list((await db.execute(inv_stmt.order_by(desc(InvoiceCase.updated_at)).limit(6))).scalars().all())

    buyer_stmt = select(BuyerProfile).where(BuyerProfile.workspace_id == auth.workspace_id)
    if term:
        buyer_stmt = buyer_stmt.where(BuyerProfile.name.ilike(pattern))
    buyers = list((await db.execute(buyer_stmt.order_by(BuyerProfile.name.asc()).limit(5))).scalars().all())

    po_stmt = (
        select(PurchaseOrder)
        .options(selectinload(PurchaseOrder.buyer))
        .where(PurchaseOrder.workspace_id == auth.workspace_id)
    )
    if term:
        po_stmt = po_stmt.where(PurchaseOrder.po_number.ilike(pattern))
    pos = list((await db.execute(po_stmt.order_by(desc(PurchaseOrder.po_date)).limit(5))).scalars().all())

    return {
        "invoices": [
            {
                "id": str(i.id),
                "invoice_number": i.invoice_number,
                "buyer_name": i.buyer.name if i.buyer else "",
                "status": i.status,
                "total_amount": str(i.total_amount),
                "currency": i.currency,
            }
            for i in invoices
        ],
        "buyers": [
            {"id": str(b.id), "name": b.name, "currency": b.default_currency}
            for b in buyers
        ],
        "purchase_orders": [
            {
                "id": str(p.id),
                "po_number": p.po_number,
                "buyer_name": p.buyer.name if p.buyer else "",
                "status": p.status,
            }
            for p in pos
        ],
    }


@router.get("/api/v1/exceptions")
async def list_prioritized_exceptions(
    status_filter: str = Query(default="OPEN"),
    severity: str | None = None,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(ValidationFinding, InvoiceCase, BuyerProfile)
        .options(selectinload(ValidationFinding.resolutions))
        .join(InvoiceCase, InvoiceCase.id == ValidationFinding.invoice_id)
        .join(BuyerProfile, BuyerProfile.id == InvoiceCase.buyer_id)
        .where(
            ValidationFinding.workspace_id == auth.workspace_id,
            ValidationFinding.validation_run_id.in_(latest_validation_ids(auth.workspace_id)),
        )
    )
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(ValidationFinding.status == status_filter.upper())
    if severity:
        stmt = stmt.where(ValidationFinding.severity == severity.upper())

    rows = (await db.execute(stmt)).all()
    assignments = {}
    if rows:
        events = await db.scalars(
            select(ActivityEvent)
            .where(
                ActivityEvent.workspace_id == auth.workspace_id,
                ActivityEvent.entity_type == "FINDING",
                ActivityEvent.action == "FINDING_ASSIGNED",
                ActivityEvent.entity_id.in_([finding.id for finding, _, _ in rows]),
            )
            .order_by(ActivityEvent.created_at.desc(), ActivityEvent.id.desc())
        )
        for event in events:
            assignments.setdefault(event.entity_id, (event.metadata_json or {}).get("assigned_user_id"))
    items = []
    for f, inv, buyer in rows:
        sev_weight = 100 if f.severity == "ERROR" else (40 if f.severity == "WARNING" else 10)
        val_score = float(Decimal(str(inv.total_amount))) / 1000.0
        priority_score = round(sev_weight + min(val_score, 100.0), 1)
        items.append(
            {
                "id": str(f.id),
                "invoice_id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "buyer_id": str(buyer.id),
                "buyer_name": buyer.name,
                "currency": inv.currency,
                "invoice_amount": str(inv.total_amount),
                "due_date": inv.due_date.isoformat() if inv.due_date else None,
                "finding_code": f.finding_code,
                "category": f.category,
                "severity": f.severity,
                "priority": (
                    "CRITICAL" if f.severity == "ERROR" and f.category in {"ARITHMETIC", "DUPLICATE_CHECK", "PRICE_CHECK", "QUANTITY_CHECK"}
                    else {"ERROR": "HIGH", "WARNING": "MEDIUM"}.get(f.severity, "LOW")
                ),
                "assigned_user_id": assignments.get(f.id),
                "resolutions": [
                    {"id": str(resolution.id), "type": resolution.resolution_type,
                     "reason": resolution.resolution_reason, "created_at": resolution.created_at.isoformat()}
                    for resolution in sorted(f.resolutions, key=lambda item: item.created_at)
                ],
                "title": f.title,
                "description": f.description,
                "expected_value": f.expected_value,
                "actual_value": f.actual_value,
                "status": f.status,
                "priority_score": priority_score,
                "created_at": f.created_at.isoformat(),
            }
        )
    items.sort(key=lambda x: x["priority_score"], reverse=True)
    return {"items": items}


class FindingAssignment(BaseModel):
    assigned_user_id: uuid.UUID | None


@router.put("/api/v1/exceptions/{finding_id}/assignment")
async def assign_exception(
    finding_id: uuid.UUID,
    payload: FindingAssignment,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    auth.require_write_role()
    finding = await db.scalar(
        select(ValidationFinding).where(
            ValidationFinding.id == finding_id,
            ValidationFinding.workspace_id == auth.workspace_id,
        ).with_for_update()
    )
    if not finding:
        raise HTTPException(status_code=404, detail="Exception not found.")
    if finding.status != "OPEN":
        raise HTTPException(status_code=409, detail="Only open exceptions can be assigned.")
    latest_run = await db.scalar(
        select(ValidationRun.id).where(
            ValidationRun.workspace_id == auth.workspace_id,
            ValidationRun.invoice_id == finding.invoice_id,
        ).order_by(ValidationRun.run_number.desc(), ValidationRun.completed_at.desc(), ValidationRun.id.desc()).limit(1)
    )
    if latest_run != finding.validation_run_id:
        raise HTTPException(status_code=409, detail="This exception has been superseded by another run.")

    assigned = payload.assigned_user_id
    name = "Unassigned"
    if assigned:
        member = await db.scalar(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == auth.workspace_id, WorkspaceMember.user_id == assigned
            )
        )
        if not member:
            raise HTTPException(status_code=404, detail="Select a member of this workspace.")
        name = member.full_name or member.email or "Workspace member"
    await record_activity(
        db, workspace_id=auth.workspace_id, entity_type="FINDING", entity_id=finding.id,
        action="FINDING_ASSIGNED", description=f"{finding.title} · {name}",
        actor_user_id=auth.user_id, actor_label=auth.actor_label,
        metadata={"invoice_id": str(finding.invoice_id), "assigned_user_id": str(assigned) if assigned else None},
    )
    await db.commit()
    return {"assigned_user_id": assigned}


@router.get("/api/v1/dashboard/analytics")
async def dashboard_analytics(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    invoices = list(
        (
            await db.execute(
                select(InvoiceCase)
                .options(selectinload(InvoiceCase.buyer))
                .where(InvoiceCase.workspace_id == auth.workspace_id)
            )
        )
        .scalars()
        .unique()
        .all()
    )
    today = datetime.now(timezone.utc).date()

    overdue_count = 0
    overdue_value = Decimal("0.00")
    buyer_perf: dict[str, dict] = {}
    aging = {"Current": 0, "1-30 Days": 0, "31-60 Days": 0, "60+ Days": 0}

    for inv in invoices:
        amt = Decimal(str(inv.total_amount))
        bname = inv.buyer.name if inv.buyer else "Unknown"
        bp = buyer_perf.setdefault(
            bname, {"buyer": bname, "total": 0, "ready": 0, "blocked": 0, "value": 0.0}
        )
        bp["total"] += 1
        bp["value"] += float(amt)
        if inv.status in {"READY_FOR_SUBMISSION", "SUBMITTED", "ACKNOWLEDGED", "PAID"}:
            bp["ready"] += 1
        if inv.status == "BLOCKED":
            bp["blocked"] += 1

        if inv.status != "PAID" and inv.due_date:
            diff = (today - inv.due_date).days
            if diff <= 0:
                aging["Current"] += 1
            elif diff <= 30:
                overdue_count += 1
                overdue_value += amt
                aging["1-30 Days"] += 1
            elif diff <= 60:
                overdue_count += 1
                overdue_value += amt
                aging["31-60 Days"] += 1
            else:
                overdue_count += 1
                overdue_value += amt
                aging["60+ Days"] += 1

    exc_rows = (
        await db.execute(
            select(ValidationFinding.category)
            .where(
                ValidationFinding.workspace_id == auth.workspace_id,
                ValidationFinding.status == "OPEN",
                ValidationFinding.validation_run_id.in_(latest_validation_ids(auth.workspace_id)),
            )
        )
    ).scalars().all()
    cat_counts: dict[str, int] = {}
    for cat in exc_rows:
        cat_counts[cat] = cat_counts.get(cat, 0) + 1

    return {
        "overdue_count": overdue_count,
        "overdue_value": str(overdue_value),
        "buyer_performance": sorted(buyer_perf.values(), key=lambda x: x["value"], reverse=True)[:6],
        "exception_breakdown": [
            {"category": k.replace("_", " ").title(), "count": v}
            for k, v in sorted(cat_counts.items(), key=lambda x: x[1], reverse=True)
        ],
        "aging_buckets": [{"bucket": k, "count": v} for k, v in aging.items()],
    }


@router.get("/api/v1/reports/analytics")
async def financial_analytics(
    currency: str | None = Query(default=None, min_length=3, max_length=10),
    buyer_id: uuid.UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(status_code=422, detail="Start date must precede the end date.")
    return await get_financial_analytics(
        db, auth.workspace_id, currency=currency.upper() if currency else None,
        buyer_id=buyer_id, date_from=date_from, date_to=date_to,
    )
