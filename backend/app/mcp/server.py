import logging
import uuid
from datetime import date
from decimal import Decimal
from functools import wraps
from typing import Any

from fastapi import HTTPException
from mcp.server import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel, Field

from app.config import get_settings
from app.database import AsyncSessionLocal
from app.mcp.auth_middleware import current_mcp_auth
from app.schemas.invoice import InvoiceCreate, InvoiceLineInput, InvoiceUpdate
from app.security.auth import AuthContext
from app.services import buyer_service, invoice_service, po_service, report_service
from app.services.activity_service import record_activity

logger = logging.getLogger("firstpass.mcp")

mcp = MCPServer(
    name="FirstPass",
    title="FirstPass Invoice Readiness MCP Server",
    description=(
        "Supplier-owned multi-buyer invoice readiness and exception-resolution workspace. "
        "All checks are deterministic (no AI inside FirstPass)."
    ),
    instructions=(
        "Use FirstPass tools to inspect buyer requirements, search purchase orders, create or update "
        "invoice cases from structured fields you extract, run deterministic readiness validation, "
        "resolve findings with audit reasons, and check submission readiness. "
        "Note: source_document_names supplied via MCP are metadata references only; actual PDFs must "
        "be uploaded through the FirstPass web UI to satisfy storage attachment rules."
    ),
)


def audited_tool(handler):
    @wraps(handler)
    async def invoke(*args, **kwargs):
        auth = current_mcp_auth.get()
        succeeded = False
        try:
            result = await handler(*args, **kwargs)
            succeeded = result.get("ok") is not False
            return result
        finally:
            if auth:
                try:
                    async with AsyncSessionLocal() as db:
                        await record_activity(
                            db, workspace_id=auth.workspace_id, entity_type="MCP_TOOL",
                            entity_id=auth.workspace_id, action="MCP_TOOL_EXECUTED",
                            description=f"{handler.__name__} {'completed' if succeeded else 'failed'}.",
                            actor_user_id=auth.user_id, actor_label=auth.actor_label,
                            metadata={"tool": handler.__name__, "ok": succeeded,
                                      "source": "streamable-http" if auth.auth_method == "mcp_key" else "playground"},
                        )
                        await db.commit()
                except Exception:
                    logger.exception("Could not record MCP tool execution for %s", handler.__name__)

    return mcp.tool()(invoke)


def _require_mcp_auth(scope: str) -> AuthContext:
    auth = current_mcp_auth.get()
    if auth is None:
        raise PermissionError("Unauthenticated MCP context.")
    auth.require_scope(scope)
    return auth


def _invoice_url(invoice_id: uuid.UUID) -> str:
    settings = get_settings()
    return f"{settings.FRONTEND_URL.rstrip('/')}/invoices/{invoice_id}"


def _serialize_error(exc: Exception) -> dict[str, Any]:
    if isinstance(exc, HTTPException):
        return {"ok": False, "status_code": exc.status_code, "error": exc.detail}
    return {"ok": False, "error": str(exc)}


class McpInvoiceLineInput(BaseModel):
    po_line_id: uuid.UUID | None = Field(
        default=None, description="Optional explicit Purchase Order Line UUID."
    )
    item_code: str | None = Field(default=None, description="SKU or item code (e.g. ICU-01).")
    description: str = Field(description="Line item description.")
    quantity: str = Field(description="Decimal quantity as string, e.g. '100'.")
    unit_price: str = Field(description="Decimal unit price as string, e.g. '550.00'.")
    discount_amount: str = Field(default="0.00", description="Line discount amount as decimal string.")
    tax_rate: str = Field(default="0", description="Tax percentage rate as string, e.g. '18' or '0'.")


@audited_tool
async def list_buyers(search: str | None = None) -> dict[str, Any]:
    """List available buyer profiles in the authenticated FirstPass workspace."""
    try:
        auth = _require_mcp_auth("read")
        async with AsyncSessionLocal() as db:
            buyers = await buyer_service.list_buyers(db, auth.workspace_id, search=search)
            return {
                "ok": True,
                "count": len(buyers),
                "buyers": [
                    {
                        "buyer_id": str(b.id),
                        "name": b.name,
                        "legal_name": b.legal_name,
                        "currency": b.default_currency,
                        "payment_terms_days": b.payment_terms_days,
                        "is_active": b.is_active,
                    }
                    for b in buyers
                ],
            }
    except Exception as exc:
        logger.exception("MCP list_buyers failed")
        return _serialize_error(exc)


@audited_tool
async def get_buyer_requirements(buyer_id: str) -> dict[str, Any]:
    """Retrieve the invoice validation rules, tolerances, and document requirements for a buyer."""
    try:
        auth = _require_mcp_auth("read")
        bid = uuid.UUID(buyer_id)
        async with AsyncSessionLocal() as db:
            buyer = await buyer_service.get_buyer(db, auth.workspace_id, bid)
            req = buyer.requirements
            return {
                "ok": True,
                "buyer_id": str(buyer.id),
                "buyer_name": buyer.name,
                "currency": req.accepted_currency if req else buyer.default_currency,
                "payment_terms_days": buyer.payment_terms_days,
                "requires_po": req.requires_po if req else True,
                "requires_grn": req.requires_grn if req else False,
                "requires_delivery_proof": req.requires_delivery_proof if req else False,
                "requires_quality_certificate": req.requires_quality_certificate if req else False,
                "requires_signed_invoice": req.requires_signed_invoice if req else False,
                "requires_gstin": req.requires_gstin if req else False,
                "price_tolerance_percent": str(req.price_tolerance_percent) if req else "0",
                "price_tolerance_absolute": str(req.price_tolerance_absolute) if req else "0.00",
                "quantity_tolerance_percent": str(req.quantity_tolerance_percent) if req else "0",
                "invoice_date_window_days": req.invoice_date_window_days if req else 90,
                "submission_instructions": req.submission_instructions if req else None,
                "document_requirements": [
                    {
                        "document_type": d.document_type,
                        "is_required": d.is_required,
                        "description": d.description,
                    }
                    for d in buyer.document_requirements
                ],
            }
    except Exception as exc:
        logger.exception("MCP get_buyer_requirements failed")
        return _serialize_error(exc)


@audited_tool
async def list_purchase_orders(
    buyer_id: str | None = None,
    search: str | None = None,
) -> dict[str, Any]:
    """List purchase orders in the workspace, optionally filtered by buyer_id or PO number search."""
    try:
        auth = _require_mcp_auth("read")
        bid = uuid.UUID(buyer_id) if buyer_id else None
        async with AsyncSessionLocal() as db:
            pos = await po_service.list_purchase_orders(
                db, auth.workspace_id, buyer_id=bid, search=search
            )
            return {
                "ok": True,
                "count": len(pos),
                "purchase_orders": [
                    {
                        "po_id": str(p.id),
                        "po_number": p.po_number,
                        "buyer_id": str(p.buyer_id),
                        "buyer_name": p.buyer_name,
                        "po_date": p.po_date.isoformat(),
                        "valid_until": p.valid_until.isoformat() if p.valid_until else None,
                        "currency": p.currency,
                        "status": p.status,
                        "total_amount": str(p.total_amount),
                    }
                    for p in pos
                ],
            }
    except Exception as exc:
        logger.exception("MCP list_purchase_orders failed")
        return _serialize_error(exc)


@audited_tool
async def get_purchase_order(po_id: str) -> dict[str, Any]:
    """Retrieve one complete purchase order including line items, remaining quantities, and GRNs."""
    try:
        auth = _require_mcp_auth("read")
        pid = uuid.UUID(po_id)
        async with AsyncSessionLocal() as db:
            po = await po_service.get_purchase_order(db, auth.workspace_id, pid)
            return {
                "ok": True,
                "po_id": str(po.id),
                "po_number": po.po_number,
                "buyer_id": str(po.buyer_id),
                "buyer_name": po.buyer_name,
                "po_date": po.po_date.isoformat(),
                "valid_until": po.valid_until.isoformat() if po.valid_until else None,
                "currency": po.currency,
                "payment_terms_days": po.payment_terms_days,
                "status": po.status,
                "total_amount": str(po.total_amount),
                "lines": [
                    {
                        "po_line_id": str(l.id),
                        "item_code": l.item_code,
                        "description": l.description,
                        "ordered_quantity": str(l.ordered_quantity),
                        "unit_price": str(l.unit_price),
                        "billed_quantity": str(l.billed_quantity),
                        "remaining_quantity": str(l.remaining_quantity),
                        "accepted_grn_quantity": str(l.accepted_grn_quantity)
                        if l.accepted_grn_quantity is not None
                        else None,
                    }
                    for l in po.lines
                ],
                "goods_receipts": [
                    {
                        "grn_id": str(g.id),
                        "grn_number": g.grn_number,
                        "received_date": g.received_date.isoformat(),
                        "status": g.status,
                    }
                    for g in po.goods_receipts
                ],
            }
    except Exception as exc:
        logger.exception("MCP get_purchase_order failed")
        return _serialize_error(exc)


@audited_tool
async def create_invoice_case(
    buyer_id: str,
    invoice_number: str,
    supplier_name: str,
    invoice_date: str,
    lines: list[McpInvoiceLineInput],
    po_id: str | None = None,
    po_reference_text: str | None = None,
    supplier_gstin: str | None = None,
    due_date: str | None = None,
    currency: str = "INR",
    subtotal: str | None = None,
    tax_amount: str | None = None,
    shipping_amount: str = "0.00",
    other_charges: str = "0.00",
    discount_amount: str = "0.00",
    total_amount: str | None = None,
    notes: str | None = None,
    source_document_names: list[str] | None = None,
    idempotency_key: str | None = None,
) -> dict[str, Any]:
    """Create a real invoice case in FirstPass from structured fields extracted by Claude."""
    try:
        auth = _require_mcp_auth("write")
        payload = InvoiceCreate(
            buyer_id=uuid.UUID(buyer_id),
            purchase_order_id=uuid.UUID(po_id) if po_id else None,
            po_reference_text=po_reference_text,
            invoice_number=invoice_number,
            supplier_name=supplier_name,
            supplier_gstin=supplier_gstin,
            invoice_date=date.fromisoformat(invoice_date),
            due_date=date.fromisoformat(due_date) if due_date else None,
            currency=currency,
            subtotal=Decimal(subtotal) if subtotal is not None else None,
            tax_amount=Decimal(tax_amount) if tax_amount is not None else None,
            shipping_amount=Decimal(shipping_amount),
            other_charges=Decimal(other_charges),
            discount_amount=Decimal(discount_amount),
            total_amount=Decimal(total_amount) if total_amount is not None else None,
            notes=notes,
            source_document_names=source_document_names,
            idempotency_key=idempotency_key,
            lines=[
                InvoiceLineInput(
                    purchase_order_line_id=l.po_line_id,
                    item_code=l.item_code,
                    description=l.description,
                    quantity=Decimal(l.quantity),
                    unit_price=Decimal(l.unit_price),
                    discount_amount=Decimal(l.discount_amount),
                    tax_rate=Decimal(l.tax_rate),
                )
                for l in lines
            ],
        )
        async with AsyncSessionLocal() as db:
            inv = await invoice_service.create_invoice(db, auth, payload)
            return {
                "ok": True,
                "invoice_id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "status": inv.status,
                "total_amount": f"{inv.currency} {inv.total_amount}",
                "dashboard_url": _invoice_url(inv.id),
                "source_document_names_noted": inv.source_document_names or [],
                "uploaded_storage_document_count": len(inv.documents),
                "storage_note": (
                    "Only metadata filenames were noted from Claude; upload actual PDFs in the FirstPass web UI "
                    "to satisfy document attachment checks."
                    if (inv.source_document_names and len(inv.documents) == 0)
                    else None
                ),
            }
    except Exception as exc:
        logger.exception("MCP create_invoice_case failed")
        return _serialize_error(exc)


@audited_tool
async def run_invoice_validation(invoice_id: str) -> dict[str, Any]:
    """Run the deterministic FirstPass validation engine on an invoice case and store findings."""
    try:
        auth = _require_mcp_auth("write")
        iid = uuid.UUID(invoice_id)
        async with AsyncSessionLocal() as db:
            run = await invoice_service.run_validation(db, auth, iid)
            inv = await invoice_service.get_invoice_orm(db, auth.workspace_id, iid)
            return {
                "ok": True,
                "validation_run_id": str(run.id),
                "run_number": run.run_number,
                "invoice_id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "overall_result": run.overall_status,
                "total_checks": run.total_checks,
                "passed_checks": run.passed_checks,
                "error_count": sum(1 for f in run.findings if f.severity == "ERROR" and f.status == "OPEN"),
                "warning_count": sum(1 for f in run.findings if f.severity == "WARNING" and f.status == "OPEN"),
                "invoice_amount": f"{inv.currency} {inv.total_amount}",
                "case_url": _invoice_url(inv.id),
                "findings": [
                    {
                        "finding_id": str(f.id),
                        "finding_code": f.finding_code,
                        "category": f.category,
                        "severity": f.severity,
                        "status": f.status,
                        "title": f.title,
                        "description": f.description,
                        "field_name": f.field_name,
                        "expected_value": f.expected_value,
                        "actual_value": f.actual_value,
                    }
                    for f in run.findings
                ],
            }
    except Exception as exc:
        logger.exception("MCP run_invoice_validation failed")
        return _serialize_error(exc)


@audited_tool
async def get_invoice_case(invoice_id: str) -> dict[str, Any]:
    """Retrieve complete details for an invoice case including latest validation, findings, and uploaded documents."""
    try:
        auth = _require_mcp_auth("read")
        iid = uuid.UUID(invoice_id)
        async with AsyncSessionLocal() as db:
            inv_orm = await invoice_service.get_invoice_orm(db, auth.workspace_id, iid)
            inv = invoice_service.to_invoice_detail(inv_orm)
            runs = await invoice_service.list_validation_runs(db, auth.workspace_id, iid)
            latest_run = runs[0] if runs else None
            return {
                "ok": True,
                "invoice_id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "supplier_name": inv.supplier_name,
                "supplier_gstin": inv.supplier_gstin,
                "buyer_id": str(inv.buyer_id),
                "buyer_name": inv.buyer_name,
                "po_id": str(inv.purchase_order_id) if inv.purchase_order_id else None,
                "po_number": inv.po_number or inv.po_reference_text,
                "invoice_date": inv.invoice_date.isoformat(),
                "due_date": inv.due_date.isoformat() if inv.due_date else None,
                "currency": inv.currency,
                "subtotal": str(inv.subtotal),
                "tax_amount": str(inv.tax_amount),
                "total_amount": str(inv.total_amount),
                "status": inv.status,
                "submission_status": inv.submission_status,
                "case_url": _invoice_url(inv.id),
                "lines": [
                    {
                        "line_id": str(l.id),
                        "item_code": l.item_code,
                        "description": l.description,
                        "quantity": str(l.quantity),
                        "unit_price": str(l.unit_price),
                        "line_total": str(l.line_total),
                    }
                    for l in inv.lines
                ],
                "latest_validation": {
                    "run_id": str(latest_run.id),
                    "run_number": latest_run.run_number,
                    "overall_status": latest_run.overall_status,
                    "completed_at": latest_run.completed_at.isoformat(),
                    "passed_checks": latest_run.passed_checks,
                    "total_checks": latest_run.total_checks,
                }
                if latest_run
                else None,
                "active_findings": [
                    {
                        "finding_id": str(f.id),
                        "severity": f.severity,
                        "status": f.status,
                        "title": f.title,
                        "expected_value": f.expected_value,
                        "actual_value": f.actual_value,
                    }
                    for f in (latest_run.findings if latest_run else [])
                    if f.status == "OPEN"
                ],
                "uploaded_documents_in_storage": [
                    {
                        "document_id": str(d.id),
                        "document_type": d.document_type,
                        "file_name": d.file_name,
                        "file_size": d.file_size,
                        "created_at": d.created_at.isoformat(),
                    }
                    for d in inv.documents
                ],
                "claude_supplied_source_document_names": inv.source_document_names or [],
            }
    except Exception as exc:
        logger.exception("MCP get_invoice_case failed")
        return _serialize_error(exc)


@audited_tool
async def list_invoice_cases(
    buyer_id: str | None = None,
    status: str | None = None,
    invoice_number: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
) -> dict[str, Any]:
    """List and filter invoice cases in the authenticated workspace."""
    try:
        auth = _require_mcp_auth("read")
        async with AsyncSessionLocal() as db:
            items = await invoice_service.list_invoices(
                db,
                auth.workspace_id,
                buyer_id=uuid.UUID(buyer_id) if buyer_id else None,
                status_filter=status,
                search=invoice_number,
                date_from=date.fromisoformat(date_from) if date_from else None,
                date_to=date.fromisoformat(date_to) if date_to else None,
            )
            return {
                "ok": True,
                "count": len(items),
                "invoices": [
                    {
                        "invoice_id": str(i.id),
                        "invoice_number": i.invoice_number,
                        "buyer_name": i.buyer_name,
                        "po_number": i.po_number or i.po_reference_text,
                        "invoice_date": i.invoice_date.isoformat(),
                        "currency": i.currency,
                        "total_amount": str(i.total_amount),
                        "status": i.status,
                        "latest_validation_status": i.latest_validation_status,
                        "open_error_count": i.open_error_count,
                        "case_url": _invoice_url(i.id),
                    }
                    for i in items
                ],
            }
    except Exception as exc:
        logger.exception("MCP list_invoice_cases failed")
        return _serialize_error(exc)


@audited_tool
async def update_invoice_case(
    invoice_id: str,
    invoice_date: str | None = None,
    due_date: str | None = None,
    notes: str | None = None,
    lines: list[McpInvoiceLineInput] | None = None,
) -> dict[str, Any]:
    """Update controlled invoice fields (invoice_date, due_date, notes, or line items) via shared service layer."""
    try:
        auth = _require_mcp_auth("write")
        iid = uuid.UUID(invoice_id)
        payload = InvoiceUpdate(
            invoice_date=date.fromisoformat(invoice_date) if invoice_date else None,
            due_date=date.fromisoformat(due_date) if due_date else None,
            notes=notes,
            lines=[
                InvoiceLineInput(
                    purchase_order_line_id=l.po_line_id,
                    item_code=l.item_code,
                    description=l.description,
                    quantity=Decimal(l.quantity),
                    unit_price=Decimal(l.unit_price),
                    discount_amount=Decimal(l.discount_amount),
                    tax_rate=Decimal(l.tax_rate),
                )
                for l in lines
            ]
            if lines is not None
            else None,
        )
        async with AsyncSessionLocal() as db:
            updated = await invoice_service.update_invoice(db, auth, iid, payload)
            return {
                "ok": True,
                "invoice_id": str(updated.id),
                "invoice_number": updated.invoice_number,
                "status": updated.status,
                "total_amount": f"{updated.currency} {updated.total_amount}",
                "case_url": _invoice_url(updated.id),
            }
    except Exception as exc:
        logger.exception("MCP update_invoice_case failed")
        return _serialize_error(exc)


@audited_tool
async def resolve_invoice_finding(
    invoice_id: str,
    finding_id: str,
    resolution_reason: str,
) -> dict[str, Any]:
    """Record an authorised resolution for a validation finding with a non-empty audit reason."""
    try:
        auth = _require_mcp_auth("write")
        iid = uuid.UUID(invoice_id)
        fid = uuid.UUID(finding_id)
        async with AsyncSessionLocal() as db:
            finding = await invoice_service.resolve_or_waive_finding(
                db, auth, iid, fid, action_type="FIXED", reason=resolution_reason
            )
            inv = await invoice_service.get_invoice_orm(db, auth.workspace_id, iid)
            return {
                "ok": True,
                "finding_id": str(finding.id),
                "finding_status": finding.status,
                "invoice_id": str(inv.id),
                "invoice_status": inv.status,
                "case_url": _invoice_url(inv.id),
            }
    except Exception as exc:
        logger.exception("MCP resolve_invoice_finding failed")
        return _serialize_error(exc)


@audited_tool
async def get_submission_checklist(invoice_id: str) -> dict[str, Any]:
    """Return required vs uploaded documents, outstanding blockers, warnings, and readiness state."""
    try:
        auth = _require_mcp_auth("read")
        iid = uuid.UUID(invoice_id)
        async with AsyncSessionLocal() as db:
            checklist = await invoice_service.get_submission_checklist(db, auth.workspace_id, iid)
            return {
                "ok": True,
                **checklist.model_dump(mode="json"),
                "case_url": _invoice_url(iid),
            }
    except Exception as exc:
        logger.exception("MCP get_submission_checklist failed")
        return _serialize_error(exc)


@audited_tool
async def generate_invoice_evidence_report(invoice_id: str) -> dict[str, Any]:
    """Generate a structured invoice readiness and evidence report from actual database records."""
    try:
        auth = _require_mcp_auth("read")
        iid = uuid.UUID(invoice_id)
        settings = get_settings()
        async with AsyncSessionLocal() as db:
            report = await report_service.get_invoice_evidence_report(
                db, auth.workspace_id, iid
            )
            return {
                "ok": True,
                "pdf_download_endpoint": f"{settings.BACKEND_URL.rstrip('/')}/api/v1/invoices/{iid}/report?format=pdf",
                "case_url": _invoice_url(iid),
                "report": report,
            }
    except Exception as exc:
        logger.exception("MCP generate_invoice_evidence_report failed")
        return _serialize_error(exc)


@audited_tool
async def mark_ready_for_submission(invoice_id: str, note: str | None = None) -> dict[str, Any]:
    """Mark an invoice READY_FOR_SUBMISSION in FirstPass only if zero unresolved blockers or warnings remain."""
    try:
        auth = _require_mcp_auth("write")
        iid = uuid.UUID(invoice_id)
        async with AsyncSessionLocal() as db:
            inv = await invoice_service.transition_invoice_status(
                db, auth, iid, "READY_FOR_SUBMISSION", note=note
            )
            return {
                "ok": True,
                "invoice_id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "status": inv.status,
                "submission_status": inv.submission_status,
                "case_url": _invoice_url(inv.id),
            }
    except Exception as exc:
        logger.exception("MCP mark_ready_for_submission failed")
        return _serialize_error(exc)


def create_mcp_asgi_app():
    settings = get_settings()
    security_settings = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=settings.mcp_allowed_host_list,
    )
    return mcp.streamable_http_app(
        streamable_http_path="/mcp",
        transport_security=security_settings,
    )
