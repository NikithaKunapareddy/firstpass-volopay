import csv
import io
import uuid
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.buyer import BuyerProfile
from app.models.invoice import InvoiceCase
from app.models.validation import ValidationFinding, ValidationRun
from app.models.workspace import Workspace
from app.schemas.audit import DashboardSummaryResponse
from app.services.invoice_service import get_invoice_orm, list_validation_runs


async def get_dashboard_summary(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    currency: str | None = None,
) -> DashboardSummaryResponse:
    stmt = (
        select(InvoiceCase)
        .options(selectinload(InvoiceCase.buyer), selectinload(InvoiceCase.purchase_order))
        .where(InvoiceCase.workspace_id == workspace_id)
        .order_by(desc(InvoiceCase.updated_at))
    )
    invoices = list((await db.execute(stmt)).scalars().unique().all())

    currencies = sorted({inv.currency for inv in invoices})
    workspace = await db.get(Workspace, workspace_id)
    currency = currency or (workspace.default_currency if workspace else "INR")
    status_counts: dict[str, int] = defaultdict(int)
    status_values: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
    monthly_counts = defaultdict(lambda: {
        "count": 0, "value": Decimal("0"), "paid": Decimal("0"),
        "outstanding": Decimal("0"), "blocked": Decimal("0"), "ready": Decimal("0"),
    })
    outstanding_value = Decimal("0.00")
    attention_queue: list[dict] = []

    for inv in invoices:
        status_counts[inv.status] += 1
        amt = inv.total_amount
        if inv.currency == currency:
            status_values[inv.status] += amt
            month = monthly_counts[inv.invoice_date.strftime("%Y-%m")]
            month["count"] += 1
            month["value"] += amt
            if inv.status != "PAID":
                outstanding_value += amt
                month["outstanding"] += amt
            if inv.status == "BLOCKED":
                month["blocked"] += amt
            if inv.status == "READY_FOR_SUBMISSION":
                month["ready"] += amt
            if inv.status == "PAID":
                paid_month = (inv.paid_at.date() if inv.paid_at else inv.invoice_date).strftime("%Y-%m")
                monthly_counts[paid_month]["paid"] += amt

        if inv.status in {"BLOCKED", "NEEDS_REVIEW", "DISPUTED", "DRAFT"}:
            attention_queue.append(
                {
                    "id": str(inv.id),
                    "invoice_number": inv.invoice_number,
                    "buyer_name": inv.buyer.name if inv.buyer else "",
                    "po_number": inv.purchase_order.po_number if inv.purchase_order else inv.po_reference_text,
                    "currency": inv.currency,
                    "total_amount": str(amt),
                    "status": inv.status,
                    "due_date": inv.due_date.isoformat() if inv.due_date else None,
                    "updated_at": inv.updated_at.isoformat(),
                }
            )

    status_distribution = [
        {"status": k, "count": v} for k, v in sorted(status_counts.items())
    ]
    value_by_status = [
        {"status": k, "value": float(v)} for k, v in sorted(status_values.items())
    ]
    monthly_trend = [
        {"month": m, **{key: float(value) for key, value in d.items()}}
        for m, d in sorted(monthly_counts.items())
    ]

    return DashboardSummaryResponse(
        currency=currency,
        currencies=sorted(set(currencies) | {currency}),
        total_invoices=len(invoices),
        blocked_invoices=status_counts.get("BLOCKED", 0),
        needs_review_invoices=status_counts.get("NEEDS_REVIEW", 0),
        ready_for_submission_invoices=status_counts.get("READY_FOR_SUBMISSION", 0),
        submitted_invoices=status_counts.get("SUBMITTED", 0) + status_counts.get("ACKNOWLEDGED", 0),
        paid_invoices=status_counts.get("PAID", 0),
        outstanding_value=outstanding_value,
        attention_required_count=len(attention_queue),
        status_distribution=status_distribution,
        value_by_status=value_by_status,
        monthly_trend=monthly_trend,
        attention_queue=attention_queue[:10],
    )


async def get_invoice_evidence_report(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    invoice_id: uuid.UUID,
) -> dict:
    inv = await get_invoice_orm(db, workspace_id, invoice_id)
    ws = (
        await db.execute(select(Workspace).where(Workspace.id == workspace_id))
    ).scalar_one()
    runs = await list_validation_runs(db, workspace_id, invoice_id)
    latest_run = runs[0] if runs else None

    findings_data = []
    resolutions_history = []
    if latest_run:
        for f in latest_run.findings:
            findings_data.append(
                {
                    "id": str(f.id),
                    "finding_code": f.finding_code,
                    "category": f.category,
                    "severity": f.severity,
                    "title": f.title,
                    "description": f.description,
                    "expected_value": f.expected_value,
                    "actual_value": f.actual_value,
                    "status": f.status,
                }
            )
            for r in f.resolutions:
                resolutions_history.append(
                    {
                        "finding_id": str(f.id),
                        "finding_title": f.title,
                        "resolution_type": r.resolution_type,
                        "resolution_reason": r.resolution_reason,
                        "created_at": r.created_at.isoformat(),
                    }
                )

    return {
        "report_id": str(uuid.uuid4()),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "workspace_name": ws.name,
        "invoice_id": str(inv.id),
        "invoice_number": inv.invoice_number,
        "supplier_name": inv.supplier_name,
        "buyer_name": inv.buyer.name if inv.buyer else "",
        "po_number": inv.purchase_order.po_number if inv.purchase_order else None,
        "po_reference_text": inv.po_reference_text,
        "invoice_date": inv.invoice_date.isoformat(),
        "due_date": inv.due_date.isoformat() if inv.due_date else None,
        "currency": inv.currency,
        "subtotal": str(inv.subtotal),
        "discount_amount": str(inv.discount_amount),
        "shipping_amount": str(inv.shipping_amount),
        "other_charges": str(inv.other_charges),
        "tax_amount": str(inv.tax_amount),
        "total_amount": str(inv.total_amount),
        "status": inv.status,
        "submission_status": inv.submission_status,
        "validation_run_id": str(latest_run.id) if latest_run else None,
        "validation_status": latest_run.overall_status if latest_run else None,
        "lines": [
            {
                "item_code": l.item_code,
                "description": l.description,
                "quantity": str(l.quantity),
                "unit_price": str(l.unit_price),
                "discount_amount": str(l.discount_amount),
                "tax_rate": str(l.tax_rate),
                "tax_amount": str(l.tax_amount),
                "line_total": str(l.line_total),
            }
            for l in inv.lines
        ],
        "findings": findings_data,
        "resolutions_history": resolutions_history,
        "documents": [
            {
                "id": str(d.id),
                "document_type": d.document_type,
                "file_name": d.file_name,
                "mime_type": d.mime_type,
                "file_size": d.file_size,
                "sha256_hash": d.sha256_hash,
                "created_at": d.created_at.isoformat(),
            }
            for d in inv.documents
        ],
        "claude_supplied_source_document_names": inv.source_document_names or [],
    }


async def get_outstanding_invoices_report(db: AsyncSession, workspace_id: uuid.UUID) -> list[dict]:
    stmt = (
        select(InvoiceCase)
        .options(selectinload(InvoiceCase.buyer), selectinload(InvoiceCase.purchase_order))
        .where(
            InvoiceCase.workspace_id == workspace_id,
            InvoiceCase.status != "PAID",
        )
        .order_by(InvoiceCase.due_date.asc())
    )
    rows = list((await db.execute(stmt)).scalars().unique().all())
    today = datetime.now(timezone.utc).date()
    return [
        {
            "invoice_id": str(r.id),
            "invoice_number": r.invoice_number,
            "buyer_name": r.buyer.name if r.buyer else "",
            "po_number": r.purchase_order.po_number if r.purchase_order else r.po_reference_text,
            "invoice_date": r.invoice_date.isoformat(),
            "due_date": r.due_date.isoformat() if r.due_date else None,
            "is_overdue": bool(r.due_date and r.due_date < today),
            "currency": r.currency,
            "total_amount": str(r.total_amount),
            "status": r.status,
            "submission_status": r.submission_status,
        }
        for r in rows
    ]


async def get_exceptions_report(db: AsyncSession, workspace_id: uuid.UUID) -> list[dict]:
    latest_subq = select(
        ValidationRun.id,
        func.row_number().over(
            partition_by=ValidationRun.invoice_id,
            order_by=(ValidationRun.run_number.desc(), ValidationRun.completed_at.desc(), ValidationRun.id.desc()),
        ).label("rank"),
    ).where(ValidationRun.workspace_id == workspace_id).subquery()
    latest_run_ids = select(latest_subq.c.id).where(latest_subq.c.rank == 1)

    stmt = (
        select(ValidationFinding, InvoiceCase, BuyerProfile)
        .join(InvoiceCase, InvoiceCase.id == ValidationFinding.invoice_id)
        .join(BuyerProfile, BuyerProfile.id == InvoiceCase.buyer_id)
        .where(
            ValidationFinding.workspace_id == workspace_id,
            ValidationFinding.status == "OPEN",
            ValidationFinding.validation_run_id.in_(latest_run_ids),
        )
        .order_by(desc(ValidationFinding.created_at))
    )
    rows = (await db.execute(stmt)).all()
    return [
        {
            "finding_id": str(f.id),
            "invoice_id": str(inv.id),
            "invoice_number": inv.invoice_number,
            "buyer_name": buyer.name,
            "finding_code": f.finding_code,
            "category": f.category,
            "severity": f.severity,
            "title": f.title,
            "expected_value": f.expected_value,
            "actual_value": f.actual_value,
            "status": f.status,
            "created_at": f.created_at.isoformat(),
        }
        for f, inv, buyer in rows
    ]


async def get_buyer_summary_report(db: AsyncSession, workspace_id: uuid.UUID) -> list[dict]:
    stmt = (
        select(InvoiceCase)
        .options(selectinload(InvoiceCase.buyer))
        .where(InvoiceCase.workspace_id == workspace_id)
    )
    invoices = list((await db.execute(stmt)).scalars().unique().all())
    grouped: dict[tuple[uuid.UUID, str], dict] = {}
    for inv in invoices:
        bname = inv.buyer.name if inv.buyer else "Unknown"
        entry = grouped.setdefault(
            (inv.buyer_id, inv.currency),
            {
                "buyer_id": str(inv.buyer_id),
                "buyer_name": bname,
                "currency": inv.currency,
                "total_invoices": 0,
                "blocked_count": 0,
                "ready_count": 0,
                "submitted_count": 0,
                "paid_count": 0,
                "total_value": Decimal("0.00"),
            },
        )
        entry["total_invoices"] += 1
        entry["total_value"] += Decimal(str(inv.total_amount))
        if inv.status == "BLOCKED":
            entry["blocked_count"] += 1
        elif inv.status == "READY_FOR_SUBMISSION":
            entry["ready_count"] += 1
        elif inv.status in {"SUBMITTED", "ACKNOWLEDGED"}:
            entry["submitted_count"] += 1
        elif inv.status == "PAID":
            entry["paid_count"] += 1

    return [
        {**v, "total_value": str(v["total_value"])} for v in sorted(grouped.values(), key=lambda x: x["buyer_name"])
    ]


async def get_validation_history_report(db: AsyncSession, workspace_id: uuid.UUID) -> list[dict]:
    stmt = (
        select(ValidationRun, InvoiceCase, BuyerProfile)
        .join(InvoiceCase, InvoiceCase.id == ValidationRun.invoice_id)
        .join(BuyerProfile, BuyerProfile.id == InvoiceCase.buyer_id)
        .where(ValidationRun.workspace_id == workspace_id)
        .order_by(desc(ValidationRun.started_at))
        .limit(200)
    )
    rows = (await db.execute(stmt)).all()
    return [
        {
            "run_id": str(run.id),
            "invoice_id": str(inv.id),
            "invoice_number": inv.invoice_number,
            "buyer_name": buyer.name,
            "run_number": run.run_number,
            "overall_status": run.overall_status,
            "total_checks": run.total_checks,
            "passed_checks": run.passed_checks,
            "failed_checks": run.failed_checks,
            "warning_checks": run.warning_checks,
            "completed_at": run.completed_at.isoformat(),
        }
        for run, inv, buyer in rows
    ]


def rows_to_csv_bytes(rows: list[dict], fieldnames: list[str] | None = None) -> bytes:
    buf = io.StringIO()
    if not rows:
        writer = csv.writer(buf)
        if fieldnames:
            writer.writerow(fieldnames)
        return buf.getvalue().encode("utf-8")
    cols = fieldnames or list(rows[0].keys())
    dict_writer = csv.DictWriter(buf, fieldnames=cols)
    dict_writer.writeheader()
    for row in rows:
        dict_writer.writerow({k: row.get(k, "") for k in cols})
    return buf.getvalue().encode("utf-8")


async def get_financial_analytics(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    currency: str | None,
    buyer_id: uuid.UUID | None,
    date_from: date | None,
    date_to: date | None,
) -> dict:
    ws = await db.get(Workspace, workspace_id)
    currencies = list((await db.scalars(select(InvoiceCase.currency).where(
        InvoiceCase.workspace_id == workspace_id
    ).distinct().order_by(InvoiceCase.currency))).all())
    code = currency or (ws.default_currency if ws else "INR")
    stmt = select(InvoiceCase).options(selectinload(InvoiceCase.buyer)).where(
        InvoiceCase.workspace_id == workspace_id, InvoiceCase.currency == code,
    )
    if buyer_id:
        stmt = stmt.where(InvoiceCase.buyer_id == buyer_id)
    if date_from:
        stmt = stmt.where(InvoiceCase.invoice_date >= date_from)
    if date_to:
        stmt = stmt.where(InvoiceCase.invoice_date <= date_to)

    invoices = list((await db.scalars(stmt)).all())
    now = datetime.now(timezone.utc)

    def aware(value: datetime) -> datetime:
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)

    def metric():
        return {"value": Decimal("0"), "count": 0, "outstanding": Decimal("0"), "blocked": Decimal("0")}

    months = defaultdict(metric)
    buyers = defaultdict(metric)
    processing = defaultdict(list)
    health = defaultdict(lambda: {"runs": 0, "failures": 0})
    payment_buckets = defaultdict(Decimal)
    exception_age = defaultdict(int)
    exposure = {"invoiced": Decimal("0"), "paid": Decimal("0"), "open": Decimal("0"), "blocked": Decimal("0")}
    for invoice in invoices:
        amount = invoice.total_amount
        month = invoice.invoice_date.strftime("%Y-%m")
        buyer = buyers[str(invoice.buyer_id)]
        buyer["name"] = invoice.buyer.name
        exposure["invoiced"] += amount
        for group in (months[month], buyer):
            group["count"] += 1
            group["value"] += amount
            if invoice.status != "PAID":
                group["outstanding"] += amount
                if invoice.status == "BLOCKED":
                    group["blocked"] += amount
        if invoice.submitted_at:
            hours = (aware(invoice.submitted_at) - aware(invoice.created_at)).total_seconds() / 3600
            if hours >= 0:
                processing[month].append(hours)
        if invoice.status == "PAID":
            exposure["paid"] += amount
        else:
            exposure["blocked" if invoice.status == "BLOCKED" else "open"] += amount
            days = (now.date() - invoice.due_date).days if invoice.due_date else None
            bucket = "No due date" if days is None else "Current" if days <= 0 else "1–30 days" if days <= 30 else "31–60 days" if days <= 60 else "61+ days"
            payment_buckets[bucket] += amount

    if invoices:
        runs = (await db.scalars(select(ValidationRun).where(
            ValidationRun.workspace_id == workspace_id,
            ValidationRun.invoice_id.in_([invoice.id for invoice in invoices]),
        ).order_by(ValidationRun.run_number.desc(), ValidationRun.completed_at.desc(), ValidationRun.id.desc()))).all()
        latest = {}
        invoice_months = {invoice.id: invoice.invoice_date.strftime("%Y-%m") for invoice in invoices}
        for run in runs:
            latest.setdefault(run.invoice_id, run.id)
            group = health[invoice_months[run.invoice_id]]
            group["runs"] += 1
            group["failures"] += int(run.overall_status == "BLOCKED")
        if latest:
            dates = (await db.scalars(select(ValidationFinding.created_at).where(
                ValidationFinding.workspace_id == workspace_id, ValidationFinding.status == "OPEN",
                ValidationFinding.validation_run_id.in_(latest.values()),
            ))).all()
            for created in dates:
                days = (now - aware(created)).days
                exception_age["0–7 days" if days <= 7 else "8–30 days" if days <= 30 else "31+ days"] += 1

    return {
        "currency": code,
        "currencies": sorted({code, *currencies}),
        "exposure": exposure,
        "months": [
            {"month": month, **group, **health[month],
             "processing_hours": sum(processing[month]) / len(processing[month]) if processing[month] else None}
            for month, group in sorted(months.items())
        ],
        "buyers": [{"id": key, **group} for key, group in buyers.items()],
        "payment_age": [{"name": name, "value": payment_buckets[name]} for name in ("Current", "1–30 days", "31–60 days", "61+ days", "No due date")],
        "exception_age": [{"name": name, "count": exception_age[name]} for name in ("0–7 days", "8–30 days", "31+ days")],
    }
