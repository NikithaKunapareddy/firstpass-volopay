from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from decimal import Decimal
import uuid

from app.models.buyer import BuyerDocumentRequirement, BuyerProfile, BuyerRequirement
from app.models.invoice import Document, InvoiceCase, InvoiceLine
from app.models.purchase_order import GoodsReceipt, PurchaseOrder, PurchaseOrderLine
from app.validators.helpers import format_inr, is_valid_gstin, money, normalize_identifier, normalize_text


@dataclass
class CandidateFinding:
    finding_code: str
    category: str
    severity: str  # ERROR | WARNING | INFO
    title: str
    description: str
    field_name: str | None = None
    expected_value: str | None = None
    actual_value: str | None = None


@dataclass
class ValidationOutcome:
    overall_status: str  # BLOCKED | NEEDS_REVIEW | READY_FOR_SUBMISSION
    total_checks: int
    passed_checks: int
    failed_checks: int
    warning_checks: int
    findings: list[CandidateFinding] = field(default_factory=list)
    line_matches: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    check_results: dict[str, str] = field(default_factory=dict)


def match_po_line(
    inv_line: InvoiceLine,
    po_lines: list[PurchaseOrderLine],
) -> tuple[PurchaseOrderLine | None, str | None]:
    """
    Deterministic PO line matching:
    1. Explicit purchase_order_line_id
    2. Exact normalized item_code / SKU
    3. Exact normalized description fallback (only if unique)
    Never uses fuzzy text matching.
    """
    po_by_id = {line.id: line for line in po_lines}
    if inv_line.purchase_order_line_id and inv_line.purchase_order_line_id in po_by_id:
        return po_by_id[inv_line.purchase_order_line_id], None

    inv_code = normalize_identifier(inv_line.item_code)
    if inv_code:
        code_matches = [
            line for line in po_lines if normalize_identifier(line.item_code) == inv_code
        ]
        if len(code_matches) == 1:
            return code_matches[0], None
        if len(code_matches) > 1:
            return None, f"Multiple PO lines match SKU '{inv_line.item_code}'. Select PO line manually."

    inv_desc = normalize_text(inv_line.description)
    if inv_desc:
        desc_matches = [
            line for line in po_lines if normalize_text(line.description) == inv_desc
        ]
        if len(desc_matches) == 1:
            return desc_matches[0], None
        if len(desc_matches) > 1:
            return None, "Multiple PO lines share the same description. Select PO line manually."

    return None, "Invoice line does not match any PO line by SKU or exact description."


def evaluate_invoice_validation(
    *,
    invoice: InvoiceCase,
    buyer: BuyerProfile,
    buyer_req: BuyerRequirement | None,
    buyer_doc_reqs: list[BuyerDocumentRequirement],
    po: PurchaseOrder | None,
    grns: list[GoodsReceipt],
    documents: list[Document],
    previously_billed_by_po_line: dict[uuid.UUID, Decimal],
    duplicate_exists: bool,
    today: date | None = None,
) -> ValidationOutcome:
    """Pure deterministic invoice validation engine. Uses Decimal only. Zero AI."""
    if today is None:
        today = datetime.now(timezone.utc).date()

    findings: list[CandidateFinding] = []
    line_matches: dict[uuid.UUID, uuid.UUID] = {}
    check_results: dict[str, str] = {}  # check_name -> PASSED | FAILED | WARNING

    # Default requirements if none configured explicitly
    requires_po = buyer_req.requires_po if buyer_req else True
    requires_grn = buyer_req.requires_grn if buyer_req else False
    requires_delivery_proof = buyer_req.requires_delivery_proof if buyer_req else False
    requires_quality_cert = buyer_req.requires_quality_certificate if buyer_req else False
    requires_signed_invoice = buyer_req.requires_signed_invoice if buyer_req else False
    requires_gstin = buyer_req.requires_gstin if buyer_req else False
    requires_valid_po_date = buyer_req.requires_valid_po_date if buyer_req else True
    price_tol_pct = Decimal(str(buyer_req.price_tolerance_percent)) if buyer_req else Decimal("0")
    price_tol_abs = Decimal(str(buyer_req.price_tolerance_absolute)) if buyer_req else Decimal("0.00")
    qty_tol_pct = Decimal(str(buyer_req.quantity_tolerance_percent)) if buyer_req else Decimal("0")
    date_window_days = buyer_req.invoice_date_window_days if buyer_req else 90
    accepted_currency = (buyer_req.accepted_currency if buyer_req else buyer.default_currency).upper()
    currency = (invoice.currency or buyer.default_currency or "INR").upper()

    # ------------------------------------------------------------------
    # CHECK 1: Required invoice fields & currency
    # ------------------------------------------------------------------
    c1_errors = 0
    if not invoice.invoice_number or not invoice.invoice_number.strip():
        c1_errors += 1
        findings.append(
            CandidateFinding(
                finding_code="MISSING_INVOICE_NUMBER",
                category="REQUIRED_FIELDS",
                severity="ERROR",
                title="Invoice number is missing",
                description="Every invoice case must include a supplier invoice number.",
                field_name="invoice_number",
                expected_value="Non-empty invoice number",
                actual_value="Empty",
            )
        )
    if not invoice.supplier_name or not invoice.supplier_name.strip():
        c1_errors += 1
        findings.append(
            CandidateFinding(
                finding_code="MISSING_SUPPLIER_NAME",
                category="REQUIRED_FIELDS",
                severity="ERROR",
                title="Supplier name is missing",
                description="Supplier name is required on the invoice.",
                field_name="supplier_name",
                expected_value="Non-empty supplier name",
                actual_value="Empty",
            )
        )
    if not buyer.is_active:
        c1_errors += 1
        findings.append(
            CandidateFinding(
                finding_code="BUYER_INACTIVE",
                category="REQUIRED_FIELDS",
                severity="ERROR",
                title="Buyer profile is archived/inactive",
                description=f"Buyer '{buyer.name}' is marked inactive in FirstPass.",
                field_name="buyer_id",
                expected_value="Active buyer",
                actual_value="Inactive",
            )
        )
    if currency != accepted_currency:
        c1_errors += 1
        findings.append(
            CandidateFinding(
                finding_code="UNACCEPTED_CURRENCY",
                category="REQUIRED_FIELDS",
                severity="ERROR",
                title="Invoice currency does not match buyer requirement",
                description=f"{buyer.name} requires invoices in {accepted_currency}.",
                field_name="currency",
                expected_value=accepted_currency,
                actual_value=currency,
            )
        )
    if not invoice.lines:
        c1_errors += 1
        findings.append(
            CandidateFinding(
                finding_code="NO_INVOICE_LINES",
                category="REQUIRED_FIELDS",
                severity="ERROR",
                title="Invoice has no line items",
                description="At least one invoice line item is required.",
                field_name="lines",
                expected_value=">= 1 line item",
                actual_value="0",
            )
        )
    check_results["required_fields"] = "FAILED" if c1_errors else "PASSED"

    # ------------------------------------------------------------------
    # CHECK 2: Buyer document requirements (FirstPass Storage attachments)
    # ------------------------------------------------------------------
    c2_errors = 0
    uploaded_types = {doc.document_type.upper() for doc in documents}
    required_doc_types: dict[str, str] = {}
    if requires_delivery_proof:
        required_doc_types["DELIVERY_PROOF"] = "Delivery proof document"
    if requires_quality_cert:
        required_doc_types["QUALITY_CERTIFICATE"] = "Quality certificate"
    if requires_signed_invoice:
        required_doc_types["SIGNED_INVOICE"] = "Signed invoice PDF"
    for doc_req in buyer_doc_reqs:
        if doc_req.is_required:
            required_doc_types[doc_req.document_type.upper()] = (
                doc_req.description or doc_req.document_type.replace("_", " ").title()
            )

    claude_noted = invoice.source_document_names or []
    for doc_type, label in required_doc_types.items():
        if doc_type not in uploaded_types:
            c2_errors += 1
            extra_note = ""
            if claude_noted:
                extra_note = (
                    f" Note: source filenames supplied via Claude ({', '.join(claude_noted)}) "
                    "are metadata only and do not substitute for uploading the file to FirstPass Storage."
                )
            findings.append(
                CandidateFinding(
                    finding_code=f"MISSING_DOC_{doc_type}",
                    category="BUYER_REQUIREMENTS",
                    severity="ERROR",
                    title=f"Required document missing: {label}",
                    description=(
                        f"{buyer.name} requires '{doc_type}' to be uploaded to FirstPass Storage "
                        f"before submission.{extra_note}"
                    ),
                    field_name="documents",
                    expected_value=f"Uploaded {doc_type} file",
                    actual_value="Not uploaded",
                )
            )
    check_results["buyer_documents"] = "FAILED" if c2_errors else "PASSED"

    # ------------------------------------------------------------------
    # CHECK 3: Purchase order existence & validity
    # ------------------------------------------------------------------
    c3_status = "PASSED"
    po_valid_for_matching = False
    if po is None:
        if requires_po:
            c3_status = "FAILED"
            findings.append(
                CandidateFinding(
                    finding_code="MISSING_PURCHASE_ORDER",
                    category="PURCHASE_ORDER",
                    severity="ERROR",
                    title="Purchase order reference is missing or not found",
                    description=f"{buyer.name} requires a valid purchase order linked to this invoice.",
                    field_name="purchase_order_id",
                    expected_value="Valid active Purchase Order",
                    actual_value=invoice.po_reference_text or "None",
                )
            )
        else:
            findings.append(
                CandidateFinding(
                    finding_code="NO_PO_LINKED",
                    category="PURCHASE_ORDER",
                    severity="INFO",
                    title="No purchase order linked (optional for this buyer)",
                    description=f"Buyer {buyer.name} does not mandate a PO; PO line checks skipped.",
                    field_name="purchase_order_id",
                    expected_value="Optional",
                    actual_value="None",
                )
            )
    else:
        if po.workspace_id != invoice.workspace_id or po.buyer_id != invoice.buyer_id:
            c3_status = "FAILED"
            findings.append(
                CandidateFinding(
                    finding_code="PO_BUYER_MISMATCH",
                    category="PURCHASE_ORDER",
                    severity="ERROR",
                    title="Purchase order belongs to a different buyer or workspace",
                    description=f"PO {po.po_number} does not belong to {buyer.name}.",
                    field_name="purchase_order_id",
                    expected_value=str(invoice.buyer_id),
                    actual_value=str(po.buyer_id),
                )
            )
        elif po.status == "CANCELLED":
            c3_status = "FAILED"
            findings.append(
                CandidateFinding(
                    finding_code="PO_CANCELLED",
                    category="PURCHASE_ORDER",
                    severity="ERROR",
                    title=f"Purchase order {po.po_number} is cancelled",
                    description="Invoices cannot be submitted against a cancelled purchase order.",
                    field_name="purchase_order_id",
                    expected_value="ACTIVE or PARTIALLY_BILLED",
                    actual_value=po.status,
                )
            )
        elif po.status == "CLOSED":
            c3_status = "WARNING"
            findings.append(
                CandidateFinding(
                    finding_code="PO_CLOSED",
                    category="PURCHASE_ORDER",
                    severity="WARNING",
                    title=f"Purchase order {po.po_number} is marked CLOSED",
                    description="Review whether additional billing against this closed PO is authorised.",
                    field_name="purchase_order_id",
                    expected_value="ACTIVE or PARTIALLY_BILLED",
                    actual_value=po.status,
                )
            )
            po_valid_for_matching = True
        else:
            po_valid_for_matching = True

        if po.currency.upper() != currency:
            c3_status = "FAILED"
            findings.append(
                CandidateFinding(
                    finding_code="PO_CURRENCY_MISMATCH",
                    category="PURCHASE_ORDER",
                    severity="ERROR",
                    title="Invoice currency differs from PO currency",
                    description=f"PO {po.po_number} is denominated in {po.currency}.",
                    field_name="currency",
                    expected_value=po.currency,
                    actual_value=currency,
                )
            )

        if requires_valid_po_date and po.valid_until and invoice.invoice_date > po.valid_until:
            c3_status = "FAILED"
            findings.append(
                CandidateFinding(
                    finding_code="PO_EXPIRED",
                    category="PURCHASE_ORDER",
                    severity="ERROR",
                    title=f"Invoice date is after PO {po.po_number} validity end date",
                    description="Invoice date exceeds the purchase order valid-until date.",
                    field_name="invoice_date",
                    expected_value=f"<= {po.valid_until.isoformat()}",
                    actual_value=invoice.invoice_date.isoformat(),
                )
            )
    check_results["purchase_order_existence"] = c3_status

    # ------------------------------------------------------------------
    # CHECK 4, 5, 6: PO Line Matching, Quantity & Price Comparisons
    # ------------------------------------------------------------------
    c4_errors = 0
    c5_errors = 0
    c6_errors = 0
    inv_qty_by_po_line: dict[uuid.UUID, Decimal] = {}

    if po is not None and po_valid_for_matching:
        po_lines = po.lines
        for idx, inv_line in enumerate(invoice.lines, start=1):
            matched_po_line, match_error = match_po_line(inv_line, po_lines)
            if matched_po_line is None:
                c4_errors += 1
                findings.append(
                    CandidateFinding(
                        finding_code="PO_LINE_MATCH_FAILED",
                        category="PO_MATCHING",
                        severity="ERROR",
                        title=f"Line {idx} ({inv_line.item_code or inv_line.description}) could not be matched to PO {po.po_number}",
                        description=match_error or "Manual PO line selection required.",
                        field_name=f"lines[{idx - 1}]",
                        expected_value="Exact SKU or explicit PO line match",
                        actual_value=inv_line.item_code or inv_line.description,
                    )
                )
                continue

            line_matches[inv_line.id] = matched_po_line.id
            inv_qty = Decimal(str(inv_line.quantity))
            inv_qty_by_po_line[matched_po_line.id] = (
                inv_qty_by_po_line.get(matched_po_line.id, Decimal("0")) + inv_qty
            )

            # Check 5: Quantity
            if inv_qty <= Decimal("0"):
                c5_errors += 1
                findings.append(
                    CandidateFinding(
                        finding_code="INVALID_LINE_QUANTITY",
                        category="QUANTITY_CHECK",
                        severity="ERROR",
                        title=f"Invalid quantity on line {idx}",
                        description="Invoice line quantity must be greater than zero.",
                        field_name=f"lines[{idx - 1}].quantity",
                        expected_value="> 0",
                        actual_value=str(inv_qty),
                    )
                )
            else:
                prev_billed = previously_billed_by_po_line.get(matched_po_line.id, Decimal("0"))
                available_qty = Decimal(str(matched_po_line.ordered_quantity)) - prev_billed
                allowed_qty = available_qty * (Decimal("1") + qty_tol_pct / Decimal("100"))
                total_attempt_qty = inv_qty_by_po_line[matched_po_line.id]
                if total_attempt_qty > allowed_qty:
                    c5_errors += 1
                    findings.append(
                        CandidateFinding(
                            finding_code="QUANTITY_EXCEEDS_PO",
                            category="QUANTITY_CHECK",
                            severity="ERROR",
                            title=f"Billed quantity exceeds available PO quantity for {matched_po_line.item_code or matched_po_line.description}",
                            description=(
                                f"PO ordered {matched_po_line.ordered_quantity}, previously billed {prev_billed}, "
                                f"available {available_qty} (tolerance {qty_tol_pct}%)."
                            ),
                            field_name=f"lines[{idx - 1}].quantity",
                            expected_value=f"<= {available_qty.normalize()}",
                            actual_value=str(total_attempt_qty.normalize()),
                        )
                    )

            # Check 6: Price comparison
            inv_price = Decimal(str(inv_line.unit_price))
            po_price = Decimal(str(matched_po_line.unit_price))
            abs_diff = abs(inv_price - po_price)
            allowed_var = max(price_tol_abs, (po_price * price_tol_pct) / Decimal("100"))
            if abs_diff > allowed_var:
                c6_errors += 1
                findings.append(
                    CandidateFinding(
                        finding_code="UNIT_PRICE_MISMATCH",
                        category="PRICE_CHECK",
                        severity="ERROR",
                        title=f"Unit price discrepancy on {matched_po_line.item_code or matched_po_line.description}",
                        description=(
                            f"Invoice unit price ({format_inr(inv_price, currency)}) differs from "
                            f"PO unit price ({format_inr(po_price, currency)}) beyond allowed tolerance "
                            f"({price_tol_pct}% / {format_inr(price_tol_abs, currency)})."
                        ),
                        field_name=f"lines[{idx - 1}].unit_price",
                        expected_value=format_inr(po_price, currency),
                        actual_value=format_inr(inv_price, currency),
                    )
                )

                # Explicit line-total impact against PO price
                expected_po_line_amount = money(inv_qty * po_price - Decimal(str(inv_line.discount_amount)))
                actual_inv_line_amount = money(inv_qty * inv_price - Decimal(str(inv_line.discount_amount)))
                if expected_po_line_amount != actual_inv_line_amount:
                    findings.append(
                        CandidateFinding(
                            finding_code="PO_LINE_TOTAL_DISCREPANCY",
                            category="PRICE_CHECK",
                            severity="ERROR",
                            title=f"Line total discrepancy against PO for {matched_po_line.item_code or matched_po_line.description}",
                            description=(
                                f"At PO unit price, line amount for qty {inv_qty.normalize()} should be "
                                f"{format_inr(expected_po_line_amount, currency)}, but invoice bills "
                                f"{format_inr(actual_inv_line_amount, currency)}."
                            ),
                            field_name=f"lines[{idx - 1}].line_total",
                            expected_value=format_inr(expected_po_line_amount, currency),
                            actual_value=format_inr(actual_inv_line_amount, currency),
                        )
                    )

    check_results["po_line_matching"] = "FAILED" if c4_errors else "PASSED"
    check_results["quantity_comparison"] = "FAILED" if c5_errors else "PASSED"
    check_results["price_comparison"] = "FAILED" if c6_errors else "PASSED"

    # ------------------------------------------------------------------
    # CHECK 7: Invoice arithmetic (Decimal)
    # ------------------------------------------------------------------
    c7_errors = 0
    calc_subtotal = Decimal("0.00")
    calc_line_tax_sum = Decimal("0.00")
    rounding_tol = Decimal("0.05")

    for idx, inv_line in enumerate(invoice.lines, start=1):
        qty = Decimal(str(inv_line.quantity))
        unit_price = Decimal(str(inv_line.unit_price))
        line_disc = Decimal(str(inv_line.discount_amount))
        tax_rate = Decimal(str(inv_line.tax_rate))

        line_base = money(qty * unit_price - line_disc)
        expected_line_tax = money(line_base * tax_rate / Decimal("100"))
        calc_subtotal += line_base
        calc_line_tax_sum += Decimal(str(inv_line.tax_amount))

        if abs(Decimal(str(inv_line.tax_amount)) - expected_line_tax) > rounding_tol:
            c7_errors += 1
            findings.append(
                CandidateFinding(
                    finding_code="LINE_TAX_ARITHMETIC_MISMATCH",
                    category="ARITHMETIC",
                    severity="ERROR",
                    title=f"Line {idx} tax amount does not match tax rate ({tax_rate}%)",
                    description="Calculated tax from line amount and supplied tax rate differs from declared line tax.",
                    field_name=f"lines[{idx - 1}].tax_amount",
                    expected_value=format_inr(expected_line_tax, currency),
                    actual_value=format_inr(Decimal(str(inv_line.tax_amount)), currency),
                )
            )

        expected_line_total = money(line_base + Decimal(str(inv_line.tax_amount)))
        if abs(Decimal(str(inv_line.line_total)) - expected_line_total) > rounding_tol:
            c7_errors += 1
            findings.append(
                CandidateFinding(
                    finding_code="LINE_TOTAL_ARITHMETIC_MISMATCH",
                    category="ARITHMETIC",
                    severity="ERROR",
                    title=f"Line {idx} total calculation mismatch",
                    description="Line total should equal (quantity * unit_price - discount + line_tax).",
                    field_name=f"lines[{idx - 1}].line_total",
                    expected_value=format_inr(expected_line_total, currency),
                    actual_value=format_inr(Decimal(str(inv_line.line_total)), currency),
                )
            )

    declared_subtotal = money(invoice.subtotal)
    if abs(declared_subtotal - money(calc_subtotal)) > rounding_tol:
        c7_errors += 1
        findings.append(
            CandidateFinding(
                finding_code="SUBTOTAL_ARITHMETIC_MISMATCH",
                category="ARITHMETIC",
                severity="ERROR",
                title="Invoice subtotal does not match sum of line amounts",
                description="Declared invoice subtotal differs from the deterministic sum of line items.",
                field_name="subtotal",
                expected_value=format_inr(calc_subtotal, currency),
                actual_value=format_inr(declared_subtotal, currency),
            )
        )

    declared_tax = money(invoice.tax_amount)
    if abs(declared_tax - money(calc_line_tax_sum)) > rounding_tol:
        c7_errors += 1
        findings.append(
            CandidateFinding(
                finding_code="TAX_ARITHMETIC_MISMATCH",
                category="ARITHMETIC",
                severity="ERROR",
                title="Invoice tax amount does not match sum of line taxes",
                description="Declared invoice tax differs from the deterministic sum of line-item tax amounts.",
                field_name="tax_amount",
                expected_value=format_inr(calc_line_tax_sum, currency),
                actual_value=format_inr(declared_tax, currency),
            )
        )

    expected_grand_total = money(
        declared_subtotal
        - Decimal(str(invoice.discount_amount))
        + Decimal(str(invoice.shipping_amount))
        + Decimal(str(invoice.other_charges))
        + Decimal(str(invoice.tax_amount))
    )
    declared_total = money(invoice.total_amount)
    if abs(declared_total - expected_grand_total) > rounding_tol:
        c7_errors += 1
        findings.append(
            CandidateFinding(
                finding_code="TOTAL_ARITHMETIC_MISMATCH",
                category="ARITHMETIC",
                severity="ERROR",
                title="Invoice grand total calculation mismatch",
                description="Declared total does not equal subtotal - discount + shipping + other_charges + tax.",
                field_name="total_amount",
                expected_value=format_inr(expected_grand_total, currency),
                actual_value=format_inr(declared_total, currency),
            )
        )
    check_results["invoice_arithmetic"] = "FAILED" if c7_errors else "PASSED"

    # ------------------------------------------------------------------
    # CHECK 8: Duplicate invoice detection
    # ------------------------------------------------------------------
    if duplicate_exists:
        check_results["duplicate_detection"] = "FAILED"
        findings.append(
            CandidateFinding(
                finding_code="DUPLICATE_INVOICE",
                category="DUPLICATE_CHECK",
                severity="ERROR",
                title="Duplicate invoice number detected for this supplier and buyer",
                description=(
                    f"Another invoice case with number '{invoice.invoice_number}' already exists "
                    f"for supplier '{invoice.supplier_name}' and buyer '{buyer.name}'."
                ),
                field_name="invoice_number",
                expected_value="Unique invoice number",
                actual_value=invoice.invoice_number,
            )
        )
    else:
        check_results["duplicate_detection"] = "PASSED"

    # ------------------------------------------------------------------
    # CHECK 9: Goods Receipt (GRN) comparison
    # ------------------------------------------------------------------
    c9_errors = 0
    if requires_grn or grns:
        if requires_grn and not grns:
            c9_errors += 1
            findings.append(
                CandidateFinding(
                    finding_code="MISSING_GRN_RECORD",
                    category="GOODS_RECEIPT",
                    severity="ERROR",
                    title="Goods Receipt Note (GRN) record is missing",
                    description=(
                        f"{buyer.name} requires Goods Receipt verification, but no GRN record "
                        "exists against the linked purchase order."
                    ),
                    field_name="goods_receipts",
                    expected_value="Recorded GRN with accepted quantities",
                    actual_value="No GRN recorded",
                )
            )
        elif grns and po is not None:
            accepted_by_po_line: dict[uuid.UUID, Decimal] = {}
            for grn in grns:
                for grn_line in grn.lines:
                    accepted_by_po_line[grn_line.purchase_order_line_id] = (
                        accepted_by_po_line.get(grn_line.purchase_order_line_id, Decimal("0"))
                        + Decimal(str(grn_line.accepted_quantity))
                    )

            for po_line_id, inv_qty in inv_qty_by_po_line.items():
                if po_line_id not in accepted_by_po_line:
                    if requires_grn:
                        c9_errors += 1
                        findings.append(
                            CandidateFinding(
                                finding_code="MISSING_GRN_LINE",
                                category="GOODS_RECEIPT",
                                severity="ERROR",
                                title="No GRN accepted quantity recorded for billed PO line",
                                description="Goods receipt exists for the PO, but this line item has no receipt confirmation.",
                                field_name="goods_receipts",
                                expected_value=f"Accepted GRN >= {inv_qty.normalize()}",
                                actual_value="0 (not in GRN)",
                            )
                        )
                    continue

                accepted_qty = accepted_by_po_line[po_line_id]
                prev_billed = previously_billed_by_po_line.get(po_line_id, Decimal("0"))
                total_billed = prev_billed + inv_qty
                allowed_grn_qty = accepted_qty * (Decimal("1") + qty_tol_pct / Decimal("100"))
                if total_billed > allowed_grn_qty:
                    c9_errors += 1
                    findings.append(
                        CandidateFinding(
                            finding_code="GRN_ACCEPTED_QTY_EXCEEDED",
                            category="GOODS_RECEIPT",
                            severity="ERROR",
                            title="Billed quantity exceeds GRN accepted quantity",
                            description=(
                                f"Total billed quantity ({total_billed.normalize()}) exceeds accepted GRN "
                                f"quantity ({accepted_qty.normalize()})."
                            ),
                            field_name="quantity",
                            expected_value=f"<= {accepted_qty.normalize()}",
                            actual_value=str(total_billed.normalize()),
                        )
                    )
    check_results["goods_receipt_comparison"] = "FAILED" if c9_errors else "PASSED"

    # ------------------------------------------------------------------
    # CHECK 10: Date validation
    # ------------------------------------------------------------------
    c10_status = "PASSED"
    if po is not None and invoice.invoice_date < po.po_date:
        c10_status = "FAILED"
        findings.append(
            CandidateFinding(
                finding_code="INVOICE_DATE_BEFORE_PO",
                category="DATE_CHECK",
                severity="ERROR",
                title="Invoice date precedes purchase order date",
                description="Invoice date cannot be earlier than the purchase order issue date.",
                field_name="invoice_date",
                expected_value=f">= {po.po_date.isoformat()}",
                actual_value=invoice.invoice_date.isoformat(),
            )
        )
    if invoice.due_date is not None and invoice.due_date < invoice.invoice_date:
        c10_status = "FAILED"
        findings.append(
            CandidateFinding(
                finding_code="DUE_DATE_BEFORE_INVOICE_DATE",
                category="DATE_CHECK",
                severity="ERROR",
                title="Due date is earlier than invoice date",
                description="Payment due date must be on or after the invoice date.",
                field_name="due_date",
                expected_value=f">= {invoice.invoice_date.isoformat()}",
                actual_value=invoice.due_date.isoformat(),
            )
        )
    if date_window_days > 0 and (today - invoice.invoice_date).days > date_window_days:
        if c10_status == "PASSED":
            c10_status = "WARNING"
        findings.append(
            CandidateFinding(
                finding_code="INVOICE_AGE_EXCEEDS_WINDOW",
                category="DATE_CHECK",
                severity="WARNING",
                title="Invoice date is older than buyer's configured date window",
                description=(
                    f"Invoice is {(today - invoice.invoice_date).days} days old; buyer configured "
                    f"window is {date_window_days} days."
                ),
                field_name="invoice_date",
                expected_value=f"Within {date_window_days} days",
                actual_value=invoice.invoice_date.isoformat(),
            )
        )
    check_results["date_validation"] = c10_status

    # ------------------------------------------------------------------
    # CHECK 11: GSTIN syntactic validation (no government API)
    # ------------------------------------------------------------------
    c11_errors = 0
    if requires_gstin and (not invoice.supplier_gstin or not invoice.supplier_gstin.strip()):
        c11_errors += 1
        findings.append(
            CandidateFinding(
                finding_code="MISSING_SUPPLIER_GSTIN",
                category="GSTIN_CHECK",
                severity="ERROR",
                title="Supplier GSTIN is required by buyer",
                description=f"{buyer.name} requires a valid supplier GSTIN on the invoice.",
                field_name="supplier_gstin",
                expected_value="15-character GSTIN",
                actual_value="Missing",
            )
        )
    elif invoice.supplier_gstin and invoice.supplier_gstin.strip():
        if not is_valid_gstin(invoice.supplier_gstin):
            c11_errors += 1
            findings.append(
                CandidateFinding(
                    finding_code="INVALID_GSTIN_FORMAT",
                    category="GSTIN_CHECK",
                    severity="ERROR",
                    title="Supplier GSTIN format is invalid",
                    description="GSTIN failed deterministic 15-character syntactic format validation.",
                    field_name="supplier_gstin",
                    expected_value="15-char format e.g. 29ABCDE1234F1Z5",
                    actual_value=invoice.supplier_gstin,
                )
            )
    check_results["gstin_check"] = "FAILED" if c11_errors else "PASSED"

    # Compute summary counts and overall status
    total_checks = len(check_results)
    passed_checks = sum(1 for v in check_results.values() if v == "PASSED")
    failed_checks = sum(1 for v in check_results.values() if v == "FAILED")
    warning_checks = sum(1 for v in check_results.values() if v == "WARNING")

    has_errors = any(f.severity == "ERROR" for f in findings)
    has_warnings = any(f.severity == "WARNING" for f in findings)
    if has_errors:
        overall_status = "BLOCKED"
    elif has_warnings:
        overall_status = "NEEDS_REVIEW"
    else:
        overall_status = "READY_FOR_SUBMISSION"

    return ValidationOutcome(
        overall_status=overall_status,
        total_checks=total_checks,
        passed_checks=passed_checks,
        failed_checks=failed_checks,
        warning_checks=warning_checks,
        findings=findings,
        line_matches=line_matches,
        check_results=check_results,
    )
