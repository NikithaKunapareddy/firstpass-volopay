from datetime import date
from decimal import Decimal
import uuid

from app.models.buyer import BuyerDocumentRequirement, BuyerProfile, BuyerRequirement
from app.models.invoice import Document, InvoiceCase, InvoiceLine
from app.models.purchase_order import (
    GoodsReceipt,
    GoodsReceiptLine,
    PurchaseOrder,
    PurchaseOrderLine,
)
from app.validators.invoice_validator import evaluate_invoice_validation


def _make_base_fixtures():
    ws_id = uuid.uuid4()
    buyer_id = uuid.uuid4()
    po_id = uuid.uuid4()
    po_line_id = uuid.uuid4()
    inv_id = uuid.uuid4()

    buyer = BuyerProfile(
        id=buyer_id,
        workspace_id=ws_id,
        name="Meridian Industrial Systems",
        payment_terms_days=30,
        default_currency="INR",
        is_active=True,
    )
    req = BuyerRequirement(
        id=uuid.uuid4(),
        workspace_id=ws_id,
        buyer_id=buyer_id,
        requires_po=True,
        requires_grn=True,
        requires_delivery_proof=True,
        requires_quality_certificate=False,
        requires_signed_invoice=False,
        requires_gstin=False,
        requires_valid_po_date=True,
        price_tolerance_percent=Decimal("1.0000"),
        price_tolerance_absolute=Decimal("0.00"),
        quantity_tolerance_percent=Decimal("0.0000"),
        invoice_date_window_days=90,
        accepted_currency="INR",
    )
    po_line = PurchaseOrderLine(
        id=po_line_id,
        workspace_id=ws_id,
        purchase_order_id=po_id,
        item_code="ICU-01",
        description="Industrial Control Unit",
        ordered_quantity=Decimal("100.0000"),
        unit_price=Decimal("500.00"),
        tax_rate=Decimal("0.00"),
        discount_amount=Decimal("0.00"),
    )
    po = PurchaseOrder(
        id=po_id,
        workspace_id=ws_id,
        buyer_id=buyer_id,
        po_number="PO-101",
        normalized_po_number="PO-101",
        po_date=date(2026, 12, 1),
        valid_until=date(2027, 3, 31),
        currency="INR",
        payment_terms_days=30,
        status="ACTIVE",
        lines=[po_line],
    )
    grn = GoodsReceipt(
        id=uuid.uuid4(),
        workspace_id=ws_id,
        buyer_id=buyer_id,
        purchase_order_id=po_id,
        grn_number="GRN-101",
        received_date=date(2026, 12, 5),
        status="RECEIVED",
        lines=[
            GoodsReceiptLine(
                id=uuid.uuid4(),
                workspace_id=ws_id,
                goods_receipt_id=uuid.uuid4(),
                purchase_order_line_id=po_line_id,
                received_quantity=Decimal("100.0000"),
                accepted_quantity=Decimal("100.0000"),
                rejected_quantity=Decimal("0.0000"),
            )
        ],
    )
    inv_line = InvoiceLine(
        id=uuid.uuid4(),
        workspace_id=ws_id,
        invoice_id=inv_id,
        purchase_order_line_id=None,
        item_code="ICU-01",
        description="Industrial Control Unit",
        quantity=Decimal("100.0000"),
        unit_price=Decimal("500.00"),
        discount_amount=Decimal("0.00"),
        tax_rate=Decimal("0.00"),
        tax_amount=Decimal("0.00"),
        line_total=Decimal("50000.00"),
    )
    invoice = InvoiceCase(
        id=inv_id,
        workspace_id=ws_id,
        buyer_id=buyer_id,
        purchase_order_id=po_id,
        po_reference_text="PO-101",
        invoice_number="INV-104",
        normalized_invoice_number="INV-104",
        supplier_name="Northstar Components",
        normalized_supplier_name="northstar components",
        invoice_date=date(2026, 12, 12),
        due_date=date(2027, 1, 11),
        currency="INR",
        subtotal=Decimal("50000.00"),
        discount_amount=Decimal("0.00"),
        shipping_amount=Decimal("0.00"),
        other_charges=Decimal("0.00"),
        tax_amount=Decimal("0.00"),
        total_amount=Decimal("50000.00"),
        lines=[inv_line],
    )
    doc = Document(
        id=uuid.uuid4(),
        workspace_id=ws_id,
        invoice_id=inv_id,
        buyer_id=buyer_id,
        document_type="DELIVERY_PROOF",
        file_name="delivery-proof.pdf",
        storage_path="test/dp.pdf",
        mime_type="application/pdf",
        file_size=1234,
        sha256_hash="a" * 64,
    )
    return ws_id, buyer, req, po, grn, invoice, doc


def test_clean_invoice_passes_ready_for_submission():
    _, buyer, req, po, grn, invoice, doc = _make_base_fixtures()
    outcome = evaluate_invoice_validation(
        invoice=invoice,
        buyer=buyer,
        buyer_req=req,
        buyer_doc_reqs=[],
        po=po,
        grns=[grn],
        documents=[doc],
        previously_billed_by_po_line={},
        duplicate_exists=False,
        today=date(2026, 12, 12),
    )
    assert outcome.overall_status == "READY_FOR_SUBMISSION"
    assert outcome.failed_checks == 0
    assert len(outcome.findings) == 0


def test_price_mismatch_and_missing_delivery_proof_blocks_invoice():
    _, buyer, req, po, grn, invoice, _ = _make_base_fixtures()
    invoice.lines[0].unit_price = Decimal("550.00")
    invoice.lines[0].line_total = Decimal("55000.00")
    invoice.subtotal = Decimal("55000.00")
    invoice.total_amount = Decimal("55000.00")
    invoice.source_document_names = ["invoice-inv-104.pdf"]  # metadata only, not uploaded!

    outcome = evaluate_invoice_validation(
        invoice=invoice,
        buyer=buyer,
        buyer_req=req,
        buyer_doc_reqs=[],
        po=po,
        grns=[grn],
        documents=[],
        previously_billed_by_po_line={},
        duplicate_exists=False,
        today=date(2026, 12, 12),
    )
    codes = {f.finding_code for f in outcome.findings}
    assert outcome.overall_status == "BLOCKED"
    assert "UNIT_PRICE_MISMATCH" in codes
    assert "PO_LINE_TOTAL_DISCREPANCY" in codes
    assert "MISSING_DOC_DELIVERY_PROOF" in codes


def test_price_within_tolerance_passes():
    _, buyer, req, po, grn, invoice, doc = _make_base_fixtures()
    # 1% of 500 = 5.00 -> 504.00 is within tolerance
    invoice.lines[0].unit_price = Decimal("504.00")
    invoice.lines[0].line_total = Decimal("50400.00")
    invoice.subtotal = Decimal("50400.00")
    invoice.total_amount = Decimal("50400.00")

    outcome = evaluate_invoice_validation(
        invoice=invoice,
        buyer=buyer,
        buyer_req=req,
        buyer_doc_reqs=[],
        po=po,
        grns=[grn],
        documents=[doc],
        previously_billed_by_po_line={},
        duplicate_exists=False,
        today=date(2026, 12, 12),
    )
    assert outcome.overall_status == "READY_FOR_SUBMISSION"


def test_quantity_exceeds_remaining_after_previous_billing():
    _, buyer, req, po, grn, invoice, doc = _make_base_fixtures()
    po_line_id = po.lines[0].id
    outcome = evaluate_invoice_validation(
        invoice=invoice,
        buyer=buyer,
        buyer_req=req,
        buyer_doc_reqs=[],
        po=po,
        grns=[grn],
        documents=[doc],
        previously_billed_by_po_line={po_line_id: Decimal("30.0000")},
        duplicate_exists=False,
        today=date(2026, 12, 12),
    )
    codes = {f.finding_code for f in outcome.findings}
    assert outcome.overall_status == "BLOCKED"
    assert "QUANTITY_EXCEEDS_PO" in codes


def test_grn_missing_and_grn_exceeded():
    _, buyer, req, po, grn, invoice, doc = _make_base_fixtures()
    outcome_missing = evaluate_invoice_validation(
        invoice=invoice,
        buyer=buyer,
        buyer_req=req,
        buyer_doc_reqs=[],
        po=po,
        grns=[],
        documents=[doc],
        previously_billed_by_po_line={},
        duplicate_exists=False,
        today=date(2026, 12, 12),
    )
    assert "MISSING_GRN_RECORD" in {f.finding_code for f in outcome_missing.findings}

    grn.lines[0].accepted_quantity = Decimal("80.0000")
    outcome_exceeded = evaluate_invoice_validation(
        invoice=invoice,
        buyer=buyer,
        buyer_req=req,
        buyer_doc_reqs=[],
        po=po,
        grns=[grn],
        documents=[doc],
        previously_billed_by_po_line={},
        duplicate_exists=False,
        today=date(2026, 12, 12),
    )
    assert "GRN_ACCEPTED_QTY_EXCEEDED" in {f.finding_code for f in outcome_exceeded.findings}


def test_arithmetic_and_decimal_rounding_and_tax():
    _, buyer, req, po, grn, invoice, doc = _make_base_fixtures()
    invoice.lines[0].tax_rate = Decimal("18.00")
    invoice.lines[0].tax_amount = Decimal("9000.00")
    invoice.lines[0].line_total = Decimal("59000.00")
    invoice.tax_amount = Decimal("9000.00")
    invoice.total_amount = Decimal("58000.00")  # wrong declared total (should be 59000.00)

    outcome = evaluate_invoice_validation(
        invoice=invoice,
        buyer=buyer,
        buyer_req=req,
        buyer_doc_reqs=[],
        po=po,
        grns=[grn],
        documents=[doc],
        previously_billed_by_po_line={},
        duplicate_exists=False,
        today=date(2026, 12, 12),
    )
    assert "TOTAL_ARITHMETIC_MISMATCH" in {f.finding_code for f in outcome.findings}

    invoice.tax_amount = Decimal("0.00")
    invoice.total_amount = Decimal("50000.00")
    outcome_tax = evaluate_invoice_validation(
        invoice=invoice,
        buyer=buyer,
        buyer_req=req,
        buyer_doc_reqs=[],
        po=po,
        grns=[grn],
        documents=[doc],
        previously_billed_by_po_line={},
        duplicate_exists=False,
        today=date(2026, 12, 12),
    )
    assert "TAX_ARITHMETIC_MISMATCH" in {f.finding_code for f in outcome_tax.findings}


def test_duplicate_detection_and_gstin_syntax_and_buyer_specific_rules():
    ws_id, buyer, req, po, grn, invoice, doc = _make_base_fixtures()
    req.requires_gstin = True
    invoice.supplier_gstin = "INVALIDGSTIN"

    outcome = evaluate_invoice_validation(
        invoice=invoice,
        buyer=buyer,
        buyer_req=req,
        buyer_doc_reqs=[
            BuyerDocumentRequirement(
                id=uuid.uuid4(),
                workspace_id=ws_id,
                buyer_id=buyer.id,
                document_type="QUALITY_CERTIFICATE",
                is_required=True,
            )
        ],
        po=po,
        grns=[grn],
        documents=[doc],
        previously_billed_by_po_line={},
        duplicate_exists=True,
        today=date(2026, 12, 12),
    )
    codes = {f.finding_code for f in outcome.findings}
    assert "DUPLICATE_INVOICE" in codes
    assert "INVALID_GSTIN_FORMAT" in codes
    assert "MISSING_DOC_QUALITY_CERTIFICATE" in codes
