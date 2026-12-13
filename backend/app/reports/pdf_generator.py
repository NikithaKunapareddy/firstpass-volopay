from io import BytesIO
from xml.sax.saxutils import escape as xml_escape
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def generate_invoice_evidence_pdf(report: dict) -> bytes:
    """Deterministic PDF evidence report built from database records using ReportLab."""
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=18 * mm,
        leftMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=f"FirstPass Evidence Report - {report.get('invoice_number', '')}",
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "FPTitle",
        parent=styles["Heading1"],
        fontSize=16,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=4,
    )
    subtitle_style = ParagraphStyle(
        "FPSub",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#475569"),
        spaceAfter=12,
    )
    h2_style = ParagraphStyle(
        "FPH2",
        parent=styles["Heading2"],
        fontSize=11,
        textColor=colors.HexColor("#0F172A"),
        spaceBefore=10,
        spaceAfter=6,
    )
    body_style = ParagraphStyle(
        "FPBody",
        parent=styles["Normal"],
        fontSize=8.5,
        textColor=colors.HexColor("#1E293B"),
        leading=12,
    )

    elements = []
    elements.append(Paragraph("FirstPass — Invoice Readiness & Evidence Report", title_style))
    elements.append(
        Paragraph(
            f"Generated at {xml_escape(str(report.get('generated_at', '')))} | Workspace: {xml_escape(str(report.get('workspace_name', '')))}",
            subtitle_style,
        )
    )

    summary_rows = [
        ["Invoice Number", str(report.get("invoice_number", "")), "Status", str(report.get("status", ""))],
        ["Supplier", str(report.get("supplier_name", "")), "Buyer", str(report.get("buyer_name", ""))],
        ["PO Reference", str(report.get("po_number") or report.get("po_reference_text") or "N/A"), "Validation", str(report.get("validation_status") or "Not Run")],
        ["Invoice Date", str(report.get("invoice_date", "")), "Due Date", str(report.get("due_date") or "N/A")],
        ["Subtotal", f"{report.get('currency', 'INR')} {report.get('subtotal', '0.00')}", "Total Amount", f"{report.get('currency', 'INR')} {report.get('total_amount', '0.00')}"],
    ]
    summary_table = Table(summary_rows, colWidths=[34 * mm, 55 * mm, 32 * mm, 53 * mm])
    summary_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F1F5F9")),
                ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#F1F5F9")),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    elements.append(summary_table)

    elements.append(Paragraph("Line Items", h2_style))
    line_rows = [["SKU", "Description", "Qty", "Unit Price", "Tax", "Line Total"]]
    for item in report.get("lines", []):
        line_rows.append(
            [
                str(item.get("item_code") or "-"),
                str(item.get("description", ""))[:45],
                str(item.get("quantity", "")),
                str(item.get("unit_price", "")),
                str(item.get("tax_amount", "0.00")),
                str(item.get("line_total", "")),
            ]
        )
    line_table = Table(line_rows, colWidths=[22 * mm, 64 * mm, 18 * mm, 24 * mm, 20 * mm, 26 * mm])
    line_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    elements.append(line_table)

    elements.append(Paragraph("Validation Findings Summary", h2_style))
    findings = report.get("findings", [])
    if not findings:
        elements.append(Paragraph("No validation discrepancies recorded in the latest run.", body_style))
    else:
        f_rows = [["Severity", "Status", "Finding", "Expected vs Actual"]]
        for f in findings:
            exp_act = f"Expected: {f.get('expected_value') or '-'} | Actual: {f.get('actual_value') or '-'}"
            f_rows.append(
                [
                    str(f.get("severity", "")),
                    str(f.get("status", "")),
                    str(f.get("title", ""))[:55],
                    exp_act[:55],
                ]
            )
        f_table = Table(f_rows, colWidths=[20 * mm, 22 * mm, 66 * mm, 66 * mm])
        f_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E293B")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("PADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        elements.append(f_table)

    elements.append(Paragraph("Stored Evidence Documents", h2_style))
    docs = report.get("documents", [])
    if not docs:
        elements.append(Paragraph("No documents uploaded to FirstPass Storage.", body_style))
    else:
        d_rows = [["Type", "File Name", "Size (bytes)", "SHA-256 (prefix)"]]
        for d in docs:
            d_rows.append(
                [
                    str(d.get("document_type", "")),
                    str(d.get("file_name", ""))[:45],
                    str(d.get("file_size", "")),
                    str(d.get("sha256_hash", ""))[:20] + "...",
                ]
            )
        d_table = Table(d_rows, colWidths=[34 * mm, 70 * mm, 26 * mm, 44 * mm])
        d_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#334155")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("PADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        elements.append(d_table)

    elements.append(Spacer(1, 10))
    elements.append(
        Paragraph(
            "Disclaimer: FirstPass performs deterministic rule-based readiness checks only. "
            "Readiness status does not guarantee buyer acceptance or payment.",
            subtitle_style,
        )
    )

    doc.build(elements)
    return buffer.getvalue()


def generate_sample_business_pdf(
    *,
    doc_title: str,
    subtitle: str,
    metadata_pairs: list[tuple[str, str]],
    line_items: list[dict] | None = None,
    notes: str = "",
) -> bytes:
    """Helper to generate realistic deterministic demonstration PDFs."""
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, rightMargin=18 * mm, leftMargin=18 * mm, topMargin=18 * mm, bottomMargin=18 * mm)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(xml_escape(doc_title), styles["Title"]),
        Paragraph(xml_escape(subtitle), styles["Normal"]),
        Spacer(1, 10),
    ]
    meta_rows = [[k, v] for k, v in metadata_pairs]
    meta_table = Table(meta_rows, colWidths=[50 * mm, 120 * mm])
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F1F5F9")),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    elements.append(meta_table)
    elements.append(Spacer(1, 12))

    if line_items:
        rows = [["SKU", "Description", "Quantity", "Unit Price", "Total"]]
        for li in line_items:
            rows.append([
                str(li.get("sku", "")),
                str(li.get("description", "")),
                str(li.get("quantity", "")),
                str(li.get("unit_price", "")),
                str(li.get("total", "")),
            ])
        t = Table(rows, colWidths=[24 * mm, 66 * mm, 24 * mm, 28 * mm, 28 * mm])
        t.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("PADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        elements.append(t)
        elements.append(Spacer(1, 12))

    if notes:
        elements.append(Paragraph(xml_escape(notes), styles["Normal"]))

    doc.build(elements)
    return buffer.getvalue()
