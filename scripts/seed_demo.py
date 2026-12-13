"""Seed realistic demonstration data and sample PDFs for FirstPass."""
import argparse
import asyncio
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "backend"))
sys.path.insert(0, str(ROOT_DIR / "scripts"))

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.buyer import BuyerDocumentRequirement, BuyerProfile, BuyerRequirement
from app.models.invoice import InvoiceCase
from app.models.purchase_order import (
    GoodsReceipt,
    GoodsReceiptLine,
    PurchaseOrder,
    PurchaseOrderLine,
)
from app.reports.pdf_generator import generate_sample_business_pdf
from app.schemas.invoice import InvoiceCreate, InvoiceLineInput
from app.security.auth import AuthContext
from app.services import invoice_service
from app.services.activity_service import record_activity
from app.validators.helpers import normalize_identifier
from create_demo_user import provision_demo_user


def generate_demo_pdfs() -> None:
    out_dir = ROOT_DIR / "demo_assets"
    out_dir.mkdir(parents=True, exist_ok=True)

    (out_dir / "po-101.pdf").write_bytes(
        generate_sample_business_pdf(
            doc_title="PURCHASE ORDER — PO-101 (DEMO)",
            subtitle="Buyer: Meridian Industrial Systems | Supplier: Northstar Components",
            metadata_pairs=[
                ("PO Number", "PO-101"),
                ("PO Date", "2026-12-01"),
                ("Valid Until", "2027-03-31"),
                ("Buyer", "Meridian Industrial Systems Pvt. Ltd."),
                ("Supplier", "Northstar Components Pvt. Ltd."),
                ("Payment Terms", "Net 30 Days"),
                ("Currency", "INR"),
            ],
            line_items=[
                {
                    "sku": "ICU-01",
                    "description": "Industrial Control Unit",
                    "quantity": "100",
                    "unit_price": "INR 500.00",
                    "total": "INR 50,000.00",
                }
            ],
            notes="Demonstration Purchase Order. Delivery proof and GRN required before invoice submission.",
        )
    )

    (out_dir / "grn-101.pdf").write_bytes(
        generate_sample_business_pdf(
            doc_title="GOODS RECEIPT NOTE — GRN-101 (DEMO)",
            subtitle="Meridian Industrial Systems Receiving Warehouse",
            metadata_pairs=[
                ("GRN Number", "GRN-101"),
                ("PO Reference", "PO-101"),
                ("Received Date", "2026-12-05"),
                ("Supplier", "Northstar Components"),
                ("Inspection Status", "100 Accepted / 0 Rejected"),
            ],
            line_items=[
                {
                    "sku": "ICU-01",
                    "description": "Industrial Control Unit (Received: 100, Accepted: 100)",
                    "quantity": "100",
                    "unit_price": "INR 500.00",
                    "total": "INR 50,000.00",
                }
            ],
            notes="Demonstration Goods Receipt Note confirming full acceptance of 100 units.",
        )
    )

    (out_dir / "inv-104-original.pdf").write_bytes(
        generate_sample_business_pdf(
            doc_title="TAX INVOICE — INV-104 (ORIGINAL DEMO)",
            subtitle="Supplier: Northstar Components -> Buyer: Meridian Industrial Systems",
            metadata_pairs=[
                ("Invoice Number", "INV-104"),
                ("Invoice Date", "2026-12-12"),
                ("Due Date", "2027-01-11"),
                ("PO Reference", "PO-101"),
                ("Supplier", "Northstar Components"),
                ("Buyer", "Meridian Industrial Systems"),
                ("Currency", "INR"),
            ],
            line_items=[
                {
                    "sku": "ICU-01",
                    "description": "Industrial Control Unit",
                    "quantity": "100",
                    "unit_price": "INR 550.00",
                    "total": "INR 55,000.00",
                }
            ],
            notes="Subtotal: INR 55,000.00 | Tax: INR 0.00 | Total: INR 55,000.00 (Demo price discrepancy).",
        )
    )

    (out_dir / "inv-104-corrected.pdf").write_bytes(
        generate_sample_business_pdf(
            doc_title="TAX INVOICE — INV-104 (CORRECTED DEMO)",
            subtitle="Supplier: Northstar Components -> Buyer: Meridian Industrial Systems",
            metadata_pairs=[
                ("Invoice Number", "INV-104"),
                ("Invoice Date", "2026-12-12"),
                ("Due Date", "2027-01-11"),
                ("PO Reference", "PO-101"),
                ("Supplier", "Northstar Components"),
                ("Buyer", "Meridian Industrial Systems"),
                ("Currency", "INR"),
            ],
            line_items=[
                {
                    "sku": "ICU-01",
                    "description": "Industrial Control Unit",
                    "quantity": "100",
                    "unit_price": "INR 500.00",
                    "total": "INR 50,000.00",
                }
            ],
            notes="Subtotal: INR 50,000.00 | Tax: INR 0.00 | Total: INR 50,000.00 (Corrected to match PO-101).",
        )
    )

    (out_dir / "delivery-proof-inv-104.pdf").write_bytes(
        generate_sample_business_pdf(
            doc_title="SIGNED DELIVERY PROOF — INV-104 (DEMO)",
            subtitle="Carrier Consignment & Receiver Sign-Off",
            metadata_pairs=[
                ("Delivery Challan", "DC-2026-104"),
                ("PO Reference", "PO-101"),
                ("Invoice Reference", "INV-104"),
                ("Delivered To", "Meridian Industrial Systems — Pune Plant"),
                ("Delivered Date", "2026-12-05"),
                ("Signed By", "R. Kulkarni (Receiving Manager)"),
            ],
            line_items=[
                {
                    "sku": "ICU-01",
                    "description": "Industrial Control Unit — Sealed Pallets (5 x 20 units)",
                    "quantity": "100",
                    "unit_price": "-",
                    "total": "Delivered Intact",
                }
            ],
            notes="Demonstration signed delivery proof document for FirstPass upload testing.",
        )
    )
    print(f"Generated demonstration PDFs in {out_dir}")


async def seed_demo_data(with_inv_104: bool = False) -> None:
    ws_id, user_id = await provision_demo_user()
    auth = AuthContext(
        workspace_id=ws_id,
        user_id=user_id,
        role="OWNER",
        actor_label="Seed Script (Demo)",
        auth_method="local_jwt",
    )

    async with AsyncSessionLocal() as db:
        # 1. Primary Demo Buyer: Meridian Industrial Systems
        meridian = (
            await db.execute(
                select(BuyerProfile).where(
                    BuyerProfile.workspace_id == ws_id,
                    BuyerProfile.name == "Meridian Industrial Systems",
                )
            )
        ).scalar_one_or_none()

        if meridian is None:
            meridian = BuyerProfile(
                workspace_id=ws_id,
                name="Meridian Industrial Systems",
                legal_name="Meridian Industrial Systems Pvt. Ltd.",
                gstin="27AABCM5678D1Z2",
                address="Plot 42, Chakan MIDC Phase II, Pune, Maharashtra 410501",
                contact_name="Rajesh Kulkarni",
                contact_email="ap@meridianindustrial.example.in",
                payment_terms_days=30,
                default_currency="INR",
                notes="[DEMO DATA] Corporate manufacturing buyer requiring strict PO, GRN, and delivery proof matching.",
                is_active=True,
            )
            db.add(meridian)
            await db.flush()

            db.add(
                BuyerRequirement(
                    workspace_id=ws_id,
                    buyer_id=meridian.id,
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
                    submission_instructions="Attach signed delivery proof matching PO-101 and GRN accepted quantities.",
                )
            )
            db.add(
                BuyerDocumentRequirement(
                    workspace_id=ws_id,
                    buyer_id=meridian.id,
                    document_type="DELIVERY_PROOF",
                    is_required=True,
                    description="Signed carrier delivery challan / POD",
                )
            )
            await record_activity(
                db,
                workspace_id=ws_id,
                entity_type="BUYER",
                entity_id=meridian.id,
                action="BUYER_CREATED",
                description="[DEMO] Seeded buyer profile 'Meridian Industrial Systems'.",
                actor_user_id=user_id,
                actor_label="Seed Script (Demo)",
            )

        # 2. Supporting Demo Buyers
        bharat = (
            await db.execute(
                select(BuyerProfile).where(
                    BuyerProfile.workspace_id == ws_id,
                    BuyerProfile.name == "Bharat Precision Engineering",
                )
            )
        ).scalar_one_or_none()
        if bharat is None:
            bharat = BuyerProfile(
                workspace_id=ws_id,
                name="Bharat Precision Engineering",
                legal_name="Bharat Precision Engineering Ltd.",
                gstin="29AAACB9012K1Z9",
                address="Peenya Industrial Area, Bengaluru 560058",
                contact_name="Meera Nair",
                contact_email="accounts@bharatprecision.example.in",
                payment_terms_days=45,
                default_currency="INR",
                notes="[DEMO DATA] Requires PO and Quality Certificate.",
                is_active=True,
            )
            db.add(bharat)
            await db.flush()
            db.add(
                BuyerRequirement(
                    workspace_id=ws_id,
                    buyer_id=bharat.id,
                    requires_po=True,
                    requires_grn=False,
                    requires_delivery_proof=False,
                    requires_quality_certificate=True,
                    requires_signed_invoice=False,
                    requires_gstin=False,
                    price_tolerance_percent=Decimal("2.0000"),
                    price_tolerance_absolute=Decimal("10.00"),
                    quantity_tolerance_percent=Decimal("0.0000"),
                    invoice_date_window_days=120,
                    accepted_currency="INR",
                    submission_instructions="Include batch quality certificate with invoice.",
                )
            )

        # 3. Primary Demo PO-101 & GRN-101
        po_101 = (
            await db.execute(
                select(PurchaseOrder).where(
                    PurchaseOrder.workspace_id == ws_id,
                    PurchaseOrder.buyer_id == meridian.id,
                    PurchaseOrder.normalized_po_number == normalize_identifier("PO-101"),
                )
            )
        ).scalar_one_or_none()

        if po_101 is None:
            po_101 = PurchaseOrder(
                workspace_id=ws_id,
                buyer_id=meridian.id,
                po_number="PO-101",
                normalized_po_number=normalize_identifier("PO-101"),
                po_date=date(2026, 12, 1),
                valid_until=date(2027, 3, 31),
                currency="INR",
                payment_terms_days=30,
                status="ACTIVE",
                notes="[DEMO DATA] Main demonstration PO for Industrial Control Units.",
            )
            db.add(po_101)
            await db.flush()

            po_101_line = PurchaseOrderLine(
                workspace_id=ws_id,
                purchase_order_id=po_101.id,
                item_code="ICU-01",
                description="Industrial Control Unit",
                ordered_quantity=Decimal("100.0000"),
                unit_price=Decimal("500.00"),
                tax_rate=Decimal("0.00"),
                discount_amount=Decimal("0.00"),
            )
            db.add(po_101_line)
            await db.flush()

            grn_101 = GoodsReceipt(
                workspace_id=ws_id,
                buyer_id=meridian.id,
                purchase_order_id=po_101.id,
                grn_number="GRN-101",
                received_date=date(2026, 12, 5),
                status="RECEIVED",
                notes="[DEMO DATA] Full quantity inspected and accepted.",
            )
            db.add(grn_101)
            await db.flush()

            db.add(
                GoodsReceiptLine(
                    workspace_id=ws_id,
                    goods_receipt_id=grn_101.id,
                    purchase_order_line_id=po_101_line.id,
                    received_quantity=Decimal("100.0000"),
                    accepted_quantity=Decimal("100.0000"),
                    rejected_quantity=Decimal("0.0000"),
                )
            )
            await record_activity(
                db,
                workspace_id=ws_id,
                entity_type="PURCHASE_ORDER",
                entity_id=po_101.id,
                action="PO_CREATED",
                description="[DEMO] Seeded PO-101 and GRN-101 for Meridian Industrial Systems.",
                actor_user_id=user_id,
                actor_label="Seed Script (Demo)",
            )

        # 4. Supporting PO-099 for Bharat Precision Engineering (for realistic baseline metrics)
        po_099 = (
            await db.execute(
                select(PurchaseOrder).where(
                    PurchaseOrder.workspace_id == ws_id,
                    PurchaseOrder.buyer_id == bharat.id,
                    PurchaseOrder.normalized_po_number == normalize_identifier("PO-099"),
                )
            )
        ).scalar_one_or_none()
        if po_099 is None:
            po_099 = PurchaseOrder(
                workspace_id=ws_id,
                buyer_id=bharat.id,
                po_number="PO-099",
                normalized_po_number=normalize_identifier("PO-099"),
                po_date=date(2026, 10, 15),
                valid_until=date(2027, 2, 28),
                currency="INR",
                payment_terms_days=45,
                status="PARTIALLY_BILLED",
                notes="[DEMO DATA] Historical PO for precision machined housings.",
            )
            db.add(po_099)
            await db.flush()
            po_099_line = PurchaseOrderLine(
                workspace_id=ws_id,
                purchase_order_id=po_099.id,
                item_code="PMH-22",
                description="Precision Machined Housing",
                ordered_quantity=Decimal("200.0000"),
                unit_price=Decimal("1200.00"),
                tax_rate=Decimal("18.00"),
                discount_amount=Decimal("0.00"),
            )
            db.add(po_099_line)
            await db.commit()

            # Create historical demo invoice INV-101 (PAID) and INV-102 (SUBMITTED)
            existing_101 = (
                await db.execute(
                    select(InvoiceCase).where(
                        InvoiceCase.workspace_id == ws_id,
                        InvoiceCase.invoice_number == "INV-101",
                    )
                )
            ).scalar_one_or_none()
            if existing_101 is None:
                inv_101 = await invoice_service.create_invoice(
                    db,
                    auth,
                    InvoiceCreate(
                        buyer_id=bharat.id,
                        purchase_order_id=po_099.id,
                        invoice_number="INV-101",
                        supplier_name="Northstar Components",
                        invoice_date=date(2026, 10, 28),
                        due_date=date(2026, 12, 12),
                        currency="INR",
                        notes="[DEMO DATA] Completed and paid historical invoice.",
                        lines=[
                            InvoiceLineInput(
                                purchase_order_line_id=po_099_line.id,
                                item_code="PMH-22",
                                description="Precision Machined Housing",
                                quantity=Decimal("50"),
                                unit_price=Decimal("1200.00"),
                                tax_rate=Decimal("18.00"),
                            )
                        ],
                    ),
                )
                # Transition directly for seeded historical record
                inv_101_orm = await invoice_service.get_invoice_orm(db, ws_id, inv_101.id)
                inv_101_orm.status = "PAID"
                inv_101_orm.submission_status = "PAID"
                inv_101_orm.submitted_at = datetime(2026, 10, 29, 10, 0, tzinfo=timezone.utc)
                inv_101_orm.acknowledged_at = datetime(2026, 11, 2, 10, 0, tzinfo=timezone.utc)
                inv_101_orm.paid_at = datetime(2026, 12, 10, 14, 0, tzinfo=timezone.utc)
                await db.commit()

            existing_102 = (
                await db.execute(
                    select(InvoiceCase).where(
                        InvoiceCase.workspace_id == ws_id,
                        InvoiceCase.invoice_number == "INV-102",
                    )
                )
            ).scalar_one_or_none()
            if existing_102 is None:
                inv_102 = await invoice_service.create_invoice(
                    db,
                    auth,
                    InvoiceCreate(
                        buyer_id=bharat.id,
                        purchase_order_id=po_099.id,
                        invoice_number="INV-102",
                        supplier_name="Northstar Components",
                        invoice_date=date(2026, 11, 20),
                        due_date=date(2027, 1, 4),
                        currency="INR",
                        notes="[DEMO DATA] Submitted historical invoice awaiting buyer acknowledgement.",
                        lines=[
                            InvoiceLineInput(
                                purchase_order_line_id=po_099_line.id,
                                item_code="PMH-22",
                                description="Precision Machined Housing",
                                quantity=Decimal("40"),
                                unit_price=Decimal("1200.00"),
                                tax_rate=Decimal("18.00"),
                            )
                        ],
                    ),
                )
                inv_102_orm = await invoice_service.get_invoice_orm(db, ws_id, inv_102.id)
                inv_102_orm.status = "SUBMITTED"
                inv_102_orm.submission_status = "SUBMITTED"
                inv_102_orm.submitted_at = datetime(2026, 11, 21, 11, 0, tzinfo=timezone.utc)
                await db.commit()
        else:
            await db.commit()

        if with_inv_104:
            existing_104 = (
                await db.execute(
                    select(InvoiceCase).where(
                        InvoiceCase.workspace_id == ws_id,
                        InvoiceCase.invoice_number == "INV-104",
                    )
                )
            ).scalar_one_or_none()
            if existing_104 is None:
                inv_104 = await invoice_service.create_invoice(
                    db,
                    auth,
                    InvoiceCreate(
                        buyer_id=meridian.id,
                        purchase_order_id=po_101.id,
                        invoice_number="INV-104",
                        supplier_name="Northstar Components",
                        invoice_date=date(2026, 12, 12),
                        due_date=date(2027, 1, 11),
                        currency="INR",
                        subtotal=Decimal("55000.00"),
                        tax_amount=Decimal("0.00"),
                        total_amount=Decimal("55000.00"),
                        notes="[DEMO DATA] Pre-seeded INV-104 with INR 550 price discrepancy.",
                        lines=[
                            InvoiceLineInput(
                                item_code="ICU-01",
                                description="Industrial Control Unit",
                                quantity=Decimal("100"),
                                unit_price=Decimal("550.00"),
                                tax_rate=Decimal("0.00"),
                            )
                        ],
                    ),
                )
                await invoice_service.run_validation(db, auth, inv_104.id)

        # 5. Additional Realistic Buyers, POs, and 13+ Invoices across scenarios
        voltaic = (
            await db.execute(
                select(BuyerProfile).where(
                    BuyerProfile.workspace_id == ws_id,
                    BuyerProfile.name == "Voltaic Heavy Electricals",
                )
            )
        ).scalar_one_or_none()
        if voltaic is None:
            voltaic = BuyerProfile(
                workspace_id=ws_id,
                name="Voltaic Heavy Electricals",
                legal_name="Voltaic Heavy Electricals Ltd.",
                gstin="24AAACV4321M1Z3",
                address="GIDC Industrial Estate, Vadodara, Gujarat 390010",
                contact_name="Vikram Desai",
                contact_email="ap@voltaicheavy.example.in",
                payment_terms_days=30,
                default_currency="INR",
                notes="[DEMO DATA] Enterprise transformer & switchgear buyer; requires GSTIN & PO.",
                is_active=True,
            )
            db.add(voltaic)
            await db.flush()
            db.add(
                BuyerRequirement(
                    workspace_id=ws_id,
                    buyer_id=voltaic.id,
                    requires_po=True,
                    requires_grn=False,
                    requires_delivery_proof=False,
                    requires_quality_certificate=False,
                    requires_signed_invoice=False,
                    requires_gstin=True,
                    requires_valid_po_date=True,
                    price_tolerance_percent=Decimal("0.5000"),
                    price_tolerance_absolute=Decimal("0.00"),
                    quantity_tolerance_percent=Decimal("0.0000"),
                    invoice_date_window_days=90,
                    accepted_currency="INR",
                    submission_instructions="Supplier GSTIN mandatory; 0.5% max unit price variance.",
                )
            )
            po_201 = PurchaseOrder(
                workspace_id=ws_id,
                buyer_id=voltaic.id,
                po_number="PO-201",
                normalized_po_number=normalize_identifier("PO-201"),
                po_date=date(2026, 9, 15),
                valid_until=date(2027, 3, 31),
                currency="INR",
                payment_terms_days=30,
                status="ACTIVE",
                notes="[DEMO DATA] Copper Busbar Assemblies",
            )
            db.add(po_201)
            await db.flush()
            po_201_line = PurchaseOrderLine(
                workspace_id=ws_id,
                purchase_order_id=po_201.id,
                item_code="CBA-10",
                description="Copper Busbar Assembly 400A",
                ordered_quantity=Decimal("250.0000"),
                unit_price=Decimal("1800.00"),
                tax_rate=Decimal("18.00"),
                discount_amount=Decimal("0.00"),
            )
            db.add(po_201_line)
            await db.commit()

            # Seed 13 varied realistic invoices across statuses & validation scenarios
            sample_specs = [
                ("INV-088", voltaic.id, po_201.id, po_201_line.id, "CBA-10", "Copper Busbar Assembly 400A", "20", "1800.00", "18.00", "29AABCN1234F1Z5", date(2026, 9, 25), date(2026, 10, 25), "PAID", False, "[DEMO] Settled Q3 invoice."),
                ("INV-091", voltaic.id, po_201.id, po_201_line.id, "CBA-10", "Copper Busbar Assembly 400A", "15", "1800.00", "18.00", "29AABCN1234F1Z5", date(2026, 10, 5), date(2026, 11, 4), "ACKNOWLEDGED", False, "[DEMO] Buyer acknowledged; payment scheduled."),
                ("INV-094", voltaic.id, po_201.id, po_201_line.id, "CBA-10", "Copper Busbar Assembly 400A", "25", "1800.00", "18.00", "29AABCN1234F1Z5", date(2026, 10, 18), date(2026, 11, 17), "SUBMITTED", False, "[DEMO] Submitted overdue invoice."),
                ("INV-096", voltaic.id, po_201.id, po_201_line.id, "CBA-10", "Copper Busbar Assembly 400A", "10", "1950.00", "18.00", "29AABCN1234F1Z5", date(2026, 11, 10), date(2026, 12, 10), "VALIDATE", True, "[DEMO] Price exceeds 0.5% tolerance."),
                ("INV-097", voltaic.id, None, None, "CBA-10", "Copper Busbar Assembly 400A", "12", "1800.00", "18.00", None, date(2026, 11, 14), date(2026, 12, 14), "VALIDATE", True, "[DEMO] Missing PO reference and missing GSTIN."),
                ("INV-098", voltaic.id, po_201.id, po_201_line.id, "CBA-10", "Copper Busbar Assembly 400A", "30", "1800.00", "18.00", "29AABCN1234F1Z5", date(2026, 11, 22), date(2026, 12, 22), "READY_FOR_SUBMISSION", True, "[DEMO] Passed all checks; ready to submit."),
                ("INV-099", bharat.id, po_099.id, None, "PMH-22", "Precision Machined Housing", "25", "1200.00", "18.00", "29AABCN1234F1Z5", date(2026, 11, 26), date(2027, 1, 10), "VALIDATE", True, "[DEMO] Missing mandatory Quality Certificate."),
                ("INV-100", bharat.id, po_099.id, None, "PMH-22", "Precision Machined Housing", "500", "1200.00", "18.00", "29AABCN1234F1Z5", date(2026, 11, 29), date(2027, 1, 13), "VALIDATE", True, "[DEMO] Quantity exceeds remaining PO balance."),
                ("INV-103", voltaic.id, po_201.id, po_201_line.id, "CBA-10", "Copper Busbar Assembly 400A", "18", "1800.00", "18.00", "29AABCN1234F1Z5", date(2026, 12, 2), date(2027, 1, 1), "READY_FOR_SUBMISSION", True, "[DEMO] Validated and certified ready."),
                ("INV-105", voltaic.id, po_201.id, po_201_line.id, "CBA-10", "Copper Busbar Assembly 400A", "22", "1800.00", "18.00", "29AABCN1234F1Z5", date(2026, 12, 4), date(2027, 1, 3), "DRAFT", False, "[DEMO] Draft invoice awaiting validation."),
                ("INV-106", meridian.id, po_101.id, None, "ICU-01", "Industrial Control Unit", "10", "500.00", "0.00", "29AABCN1234F1Z5", date(2026, 12, 6), date(2027, 1, 5), "VALIDATE", True, "[DEMO] Missing delivery proof attachment."),
                ("INV-107", voltaic.id, po_201.id, po_201_line.id, "CBA-10", "Copper Busbar Assembly 400A", "14", "1800.00", "18.00", "29AABCN1234F1Z5", date(2026, 12, 8), date(2027, 1, 7), "PAID", False, "[DEMO] Settled via NEFT."),
                ("INV-108", voltaic.id, po_201.id, po_201_line.id, "CBA-10", "Copper Busbar Assembly 400A", "8", "1800.00", "18.00", "29AABCN1234F1Z5", date(2026, 12, 9), date(2027, 1, 8), "DISPUTED", False, "[DEMO] Buyer disputed batch serial reference."),
            ]
            for (
                inv_num,
                b_id,
                p_id,
                pl_id,
                sku,
                desc,
                qty_s,
                price_s,
                tax_s,
                gstin,
                inv_dt,
                due_dt,
                target_st,
                run_val,
                note_s,
            ) in sample_specs:
                exists = (
                    await db.execute(
                        select(InvoiceCase.id).where(
                            InvoiceCase.workspace_id == ws_id,
                            InvoiceCase.invoice_number == inv_num,
                        )
                    )
                ).scalar_one_or_none()
                if exists:
                    continue
                created_inv = await invoice_service.create_invoice(
                    db,
                    auth,
                    InvoiceCreate(
                        buyer_id=b_id,
                        purchase_order_id=p_id,
                        invoice_number=inv_num,
                        supplier_name="Northstar Components",
                        supplier_gstin=gstin,
                        invoice_date=inv_dt,
                        due_date=due_dt,
                        currency="INR",
                        notes=note_s,
                        lines=[
                            InvoiceLineInput(
                                purchase_order_line_id=pl_id,
                                item_code=sku,
                                description=desc,
                                quantity=Decimal(qty_s),
                                unit_price=Decimal(price_s),
                                tax_rate=Decimal(tax_s),
                            )
                        ],
                    ),
                )
                if run_val:
                    await invoice_service.run_validation(db, auth, created_inv.id)
                if target_st in {"PAID", "ACKNOWLEDGED", "SUBMITTED", "DISPUTED", "READY_FOR_SUBMISSION"}:
                    orm = await invoice_service.get_invoice_orm(db, ws_id, created_inv.id)
                    orm.status = target_st
                    orm.submission_status = "READY" if target_st == "READY_FOR_SUBMISSION" else target_st
                    if target_st in {"SUBMITTED", "ACKNOWLEDGED", "PAID"}:
                        orm.submitted_at = datetime.combine(inv_dt + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc)
                    if target_st in {"ACKNOWLEDGED", "PAID"}:
                        orm.acknowledged_at = datetime.combine(inv_dt + timedelta(days=3), datetime.min.time(), tzinfo=timezone.utc)
                    if target_st == "PAID":
                        orm.paid_at = datetime.combine(inv_dt + timedelta(days=15), datetime.min.time(), tzinfo=timezone.utc)
                    await db.commit()

    generate_demo_pdfs()
    print("Demo seeding complete.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--with-inv-104", action="store_true", help="Also seed INV-104 for UI testing before Claude")
    args = parser.parse_args()
    asyncio.run(seed_demo_data(with_inv_104=args.with_inv_104))
