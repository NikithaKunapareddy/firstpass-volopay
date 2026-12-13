import uuid
from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_auth
from app.reports.pdf_generator import generate_invoice_evidence_pdf
from app.security.auth import AuthContext
from app.services import report_service

router = APIRouter(tags=["reports"])


@router.get("/api/v1/invoices/{invoice_id}/report")
async def get_invoice_report(
    invoice_id: uuid.UUID,
    format: str = Query(default="json", pattern="^(json|pdf)$"),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    report = await report_service.get_invoice_evidence_report(db, auth.workspace_id, invoice_id)
    if format == "pdf":
        pdf_bytes = generate_invoice_evidence_pdf(report)
        safe_num = "".join(ch for ch in str(report["invoice_number"]) if ch.isalnum() or ch in "-_.") or "invoice"
        filename = f"firstpass-evidence-{safe_num}.pdf"
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    return report


@router.get("/api/v1/reports/outstanding")
async def get_outstanding_report(
    format: str = Query(default="json", pattern="^(json|csv)$"),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    rows = await report_service.get_outstanding_invoices_report(db, auth.workspace_id)
    if format == "csv":
        csv_bytes = report_service.rows_to_csv_bytes(
            rows,
            [
                "invoice_id",
                "invoice_number",
                "buyer_name",
                "po_number",
                "invoice_date",
                "due_date",
                "is_overdue",
                "currency",
                "total_amount",
                "status",
                "submission_status",
            ],
        )
        return Response(
            content=csv_bytes,
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="outstanding-invoices.csv"'},
        )
    return {"items": rows}


@router.get("/api/v1/reports/exceptions")
async def get_exceptions_report(
    format: str = Query(default="json", pattern="^(json|csv)$"),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    rows = await report_service.get_exceptions_report(db, auth.workspace_id)
    if format == "csv":
        csv_bytes = report_service.rows_to_csv_bytes(
            rows,
            [
                "finding_id",
                "invoice_id",
                "invoice_number",
                "buyer_name",
                "finding_code",
                "category",
                "severity",
                "title",
                "expected_value",
                "actual_value",
                "status",
                "created_at",
            ],
        )
        return Response(
            content=csv_bytes,
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="open-exceptions.csv"'},
        )
    return {"items": rows}


@router.get("/api/v1/reports/buyer-summary")
async def get_buyer_summary_report(
    format: str = Query(default="json", pattern="^(json|csv)$"),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    rows = await report_service.get_buyer_summary_report(db, auth.workspace_id)
    if format == "csv":
        csv_bytes = report_service.rows_to_csv_bytes(
            rows,
            [
                "buyer_id",
                "buyer_name",
                "currency",
                "total_invoices",
                "blocked_count",
                "ready_count",
                "submitted_count",
                "paid_count",
                "total_value",
            ],
        )
        return Response(
            content=csv_bytes,
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="buyer-summary.csv"'},
        )
    return {"items": rows}


@router.get("/api/v1/reports/validation-history")
async def get_validation_history_report(
    format: str = Query(default="json", pattern="^(json|csv)$"),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    rows = await report_service.get_validation_history_report(db, auth.workspace_id)
    if format == "csv":
        csv_bytes = report_service.rows_to_csv_bytes(
            rows,
            [
                "run_id",
                "invoice_id",
                "invoice_number",
                "buyer_name",
                "run_number",
                "overall_status",
                "total_checks",
                "passed_checks",
                "failed_checks",
                "warning_checks",
                "completed_at",
            ],
        )
        return Response(
            content=csv_bytes,
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="validation-history.csv"'},
        )
    return {"items": rows}
