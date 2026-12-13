import uuid
import pytest
from httpx import AsyncClient

from app.database import AsyncSessionLocal
from app.models.workspace import LocalUser, Workspace, WorkspaceMember
from app.security.auth import create_local_access_token, hash_password


async def _create_workspace_user(email: str, ws_name: str, role: str = "OWNER") -> tuple[uuid.UUID, uuid.UUID, str]:
    async with AsyncSessionLocal() as db:
        ws = Workspace(name=ws_name, country="India", default_currency="INR")
        db.add(ws)
        await db.flush()
        user = LocalUser(
            email=email,
            full_name=f"{ws_name} User",
            password_hash=hash_password("TestPass123!"),
        )
        db.add(user)
        await db.flush()
        db.add(
            WorkspaceMember(
                workspace_id=ws.id,
                user_id=user.id,
                email=email,
                full_name=user.full_name,
                role=role,
            )
        )
        await db.commit()
        token = create_local_access_token(user.id, email, ws.id, role)
        return ws.id, user.id, token


@pytest.mark.asyncio
async def test_full_rest_workflow_and_security_isolation(client: AsyncClient):
    ws_a_id, _, token_a = await _create_workspace_user("owner-a@test.in", "Workspace A", "OWNER")
    ws_b_id, _, token_b = await _create_workspace_user("owner-b@test.in", "Workspace B", "OWNER")

    # Add a FINANCE_OPERATOR to Workspace A to test critical waiver permission
    async with AsyncSessionLocal() as db:
        op_user = LocalUser(
            email="operator-a@test.in",
            full_name="Operator A",
            password_hash=hash_password("TestPass123!"),
        )
        db.add(op_user)
        await db.flush()
        db.add(
            WorkspaceMember(
                workspace_id=ws_a_id,
                user_id=op_user.id,
                email=op_user.email,
                full_name=op_user.full_name,
                role="FINANCE_OPERATOR",
            )
        )
        await db.commit()
        token_op_a = create_local_access_token(op_user.id, op_user.email, ws_a_id, "FINANCE_OPERATOR")

    headers_a = {"Authorization": f"Bearer {token_a}"}
    headers_b = {"Authorization": f"Bearer {token_b}"}
    headers_op_a = {"Authorization": f"Bearer {token_op_a}"}

    # 1. Login endpoint test
    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "owner-a@test.in", "password": "TestPass123!"},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["user"]["workspace_id"] == str(ws_a_id)

    # 2. Buyer + requirements creation
    buyer_resp = await client.post(
        "/api/v1/buyers",
        headers=headers_a,
        json={
            "name": "Meridian Industrial Systems",
            "payment_terms_days": 30,
            "default_currency": "INR",
            "requirements": {
                "requires_po": True,
                "requires_grn": True,
                "requires_delivery_proof": True,
                "price_tolerance_percent": "1.00",
                "quantity_tolerance_percent": "0.00",
                "accepted_currency": "INR",
            },
        },
    )
    assert buyer_resp.status_code == 201
    buyer_id = buyer_resp.json()["id"]

    # 3. Purchase order + GRN creation
    po_resp = await client.post(
        "/api/v1/purchase-orders",
        headers=headers_a,
        json={
            "buyer_id": buyer_id,
            "po_number": "PO-101",
            "po_date": "2026-12-01",
            "valid_until": "2027-03-31",
            "currency": "INR",
            "lines": [
                {
                    "item_code": "ICU-01",
                    "description": "Industrial Control Unit",
                    "ordered_quantity": "100",
                    "unit_price": "500.00",
                }
            ],
        },
    )
    assert po_resp.status_code == 201
    po_id = po_resp.json()["id"]
    po_line_id = po_resp.json()["lines"][0]["id"]

    grn_resp = await client.post(
        f"/api/v1/purchase-orders/{po_id}/goods-receipts",
        headers=headers_a,
        json={
            "grn_number": "GRN-101",
            "received_date": "2026-12-05",
            "lines": [
                {
                    "purchase_order_line_id": po_line_id,
                    "received_quantity": "100",
                    "accepted_quantity": "100",
                    "rejected_quantity": "0",
                }
            ],
        },
    )
    assert grn_resp.status_code == 201

    # 4. Create invoice with price mismatch (550 vs 500)
    inv_resp = await client.post(
        "/api/v1/invoices",
        headers=headers_a,
        json={
            "buyer_id": buyer_id,
            "purchase_order_id": po_id,
            "invoice_number": "INV-104",
            "supplier_name": "Northstar Components",
            "invoice_date": "2026-12-12",
            "currency": "INR",
            "subtotal": "55000.00",
            "tax_amount": "0.00",
            "total_amount": "55000.00",
            "lines": [
                {
                    "item_code": "ICU-01",
                    "description": "Industrial Control Unit",
                    "quantity": "100",
                    "unit_price": "550.00",
                }
            ],
        },
    )
    assert inv_resp.status_code == 201
    inv_id = inv_resp.json()["id"]

    # Duplicate invoice creation must return 409
    dup_resp = await client.post(
        "/api/v1/invoices",
        headers=headers_a,
        json={
            "buyer_id": buyer_id,
            "purchase_order_id": po_id,
            "invoice_number": "INV-104",
            "supplier_name": "Northstar Components",
            "invoice_date": "2026-12-12",
            "currency": "INR",
            "lines": [
                {
                    "item_code": "ICU-01",
                    "description": "Industrial Control Unit",
                    "quantity": "100",
                    "unit_price": "550.00",
                }
            ],
        },
    )
    assert dup_resp.status_code == 409

    # 5. Run validation -> BLOCKED
    val_resp = await client.post(f"/api/v1/invoices/{inv_id}/validate", headers=headers_a)
    assert val_resp.status_code == 200
    assert val_resp.json()["overall_status"] == "BLOCKED"
    findings = val_resp.json()["findings"]
    assert any(f["finding_code"] == "UNIT_PRICE_MISMATCH" for f in findings)
    assert any(f["finding_code"] == "MISSING_DOC_DELIVERY_PROOF" for f in findings)

    # 6. Security check: FINANCE_OPERATOR cannot waive critical ERROR finding
    price_finding_id = next(f["id"] for f in findings if f["finding_code"] == "UNIT_PRICE_MISMATCH")
    waive_forbidden = await client.post(
        f"/api/v1/invoices/{inv_id}/findings/{price_finding_id}/waive",
        headers=headers_op_a,
        json={"resolution_reason": "Trying to bypass critical error"},
    )
    assert waive_forbidden.status_code == 403

    # 7. Invalid status transition (BLOCKED -> PAID or BLOCKED -> READY_FOR_SUBMISSION) must fail
    bad_ready = await client.post(f"/api/v1/invoices/{inv_id}/mark-ready", headers=headers_a)
    assert bad_ready.status_code == 400
    bad_paid = await client.post(f"/api/v1/invoices/{inv_id}/mark-paid", headers=headers_a)
    assert bad_paid.status_code == 400

    # 8. Upload delivery proof document
    upload_resp = await client.post(
        f"/api/v1/invoices/{inv_id}/documents",
        headers=headers_a,
        data={"document_type": "DELIVERY_PROOF"},
        files={"file": ("delivery-proof.pdf", b"%PDF-1.4 demo content", "application/pdf")},
    )
    assert upload_resp.status_code == 201
    doc_id = upload_resp.json()["id"]

    content_path = f"/api/v1/documents/{doc_id}/content"
    evidence = await client.get(content_path, headers=headers_a)
    assert evidence.content == b"%PDF-1.4 demo content"
    assert (await client.get(content_path, headers=headers_b)).status_code == 404

    review_path = f"/api/v1/invoices/{inv_id}/documents/{doc_id}/field-review"
    review = (await client.get(review_path, headers=headers_a)).json()
    review_payload = {"revision": review["revision"], "decisions": {"invoice_number": "accepted"}}
    saved = await client.put(review_path, headers=headers_a, json=review_payload)
    assert saved.json()["decisions"] == {"invoice_number": "accepted"}
    assert (await client.put(review_path, headers=headers_a, json=review_payload)).status_code == 409
    assert (await client.get(review_path, headers=headers_b)).status_code == 404

    replaced = await client.put(
        content_path, headers=headers_a,
        files={"file": ("proof-v2.pdf", b"%PDF-1.4 updated proof", "application/pdf")},
    )
    assert replaced.status_code == 200
    assert replaced.json()["id"] == doc_id
    assert replaced.json()["sha256_hash"] != upload_resp.json()["sha256_hash"]
    assert (await client.get(review_path, headers=headers_a)).json()["decisions"] == {}

    comparison = await client.get(f"/api/v1/invoices/{inv_id}/po-match", headers=headers_a)
    assert comparison.status_code == 200
    assert float(comparison.json()["lines"][0]["price_diff"]) == 50
    assert val_resp.json()["check_results"]["price_comparison"] == "FAILED"

    # 9. Cross-workspace isolation tests: Workspace B cannot read invoice, buyer, or download doc!
    assert (await client.get(f"/api/v1/invoices/{inv_id}", headers=headers_b)).status_code == 404
    assert (await client.get(f"/api/v1/buyers/{buyer_id}", headers=headers_b)).status_code == 404
    assert (await client.get(f"/api/v1/documents/{doc_id}/download-url", headers=headers_b)).status_code == 404
    assert (await client.delete(f"/api/v1/documents/{doc_id}", headers=headers_b)).status_code == 404

    # 10. Edit unit price to 500.00 & revalidate -> READY_FOR_SUBMISSION
    patch_resp = await client.patch(
        f"/api/v1/invoices/{inv_id}",
        headers=headers_a,
        json={
            "lines": [
                {
                    "item_code": "ICU-01",
                    "description": "Industrial Control Unit",
                    "quantity": "100",
                    "unit_price": "500.00",
                }
            ]
        },
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["total_amount"] == "50000.00"

    reval_resp = await client.post(f"/api/v1/invoices/{inv_id}/validate", headers=headers_a)
    assert reval_resp.status_code == 200
    assert reval_resp.json()["overall_status"] == "READY_FOR_SUBMISSION"

    # Historical validation runs preserved (2 runs)
    runs_resp = await client.get(f"/api/v1/invoices/{inv_id}/validation-runs", headers=headers_a)
    assert len(runs_resp.json()) == 2

    # 11. PDF Evidence Report & CSV Reports
    pdf_resp = await client.get(f"/api/v1/invoices/{inv_id}/report?format=pdf", headers=headers_a)
    assert pdf_resp.status_code == 200
    assert pdf_resp.headers["content-type"] == "application/pdf"
    assert pdf_resp.content.startswith(b"%PDF")

    csv_resp = await client.get("/api/v1/reports/outstanding?format=csv", headers=headers_a)
    assert csv_resp.status_code == 200
    assert "INV-104" in csv_resp.text

    # Superseded findings from run #1 must NOT leak into /api/v1/reports/exceptions after run #2 passed
    exc_report = await client.get("/api/v1/reports/exceptions", headers=headers_a)
    assert exc_report.status_code == 200
    assert all(row["invoice_id"] != inv_id for row in exc_report.json()["items"])

    # Superseded finding cannot be resolved/waived
    stale_resolve = await client.post(
        f"/api/v1/invoices/{inv_id}/findings/{price_finding_id}/resolve",
        headers=headers_a,
        json={"resolution_reason": "Attempting stale resolution"},
    )
    assert stale_resolve.status_code == 409

    # Duplicate GRN number returns 409 (not 500), and replacing GRN-linked PO lines returns 409
    dup_grn = await client.post(
        f"/api/v1/purchase-orders/{po_id}/goods-receipts",
        headers=headers_a,
        json={
            "grn_number": "GRN-101",
            "received_date": "2026-12-06",
            "lines": [
                {
                    "purchase_order_line_id": po_line_id,
                    "received_quantity": "10",
                    "accepted_quantity": "10",
                    "rejected_quantity": "0",
                }
            ],
        },
    )
    assert dup_grn.status_code == 409

    bad_po_lines = await client.patch(
        f"/api/v1/purchase-orders/{po_id}",
        headers=headers_a,
        json={
            "lines": [
                {
                    "item_code": "ICU-02",
                    "description": "Replacement",
                    "ordered_quantity": "50",
                    "unit_price": "500.00",
                }
            ]
        },
    )
    assert bad_po_lines.status_code == 409

    # Clearing/unmatching po_reference_text clears purchase_order_id too
    clear_po_resp = await client.patch(
        f"/api/v1/invoices/{inv_id}",
        headers=headers_a,
        json={"po_reference_text": "PO-NONEXISTENT"},
    )
    assert clear_po_resp.status_code == 200
    assert clear_po_resp.json()["purchase_order_id"] is None

    # Workspace update with '&' in name succeeds & PDF export handles XML-special chars safely
    ws_patch = await client.patch(
        "/api/v1/workspace",
        headers=headers_a,
        json={"name": "Workspace A & Sons", "default_currency": "inr"},
    )
    assert ws_patch.status_code == 200
    assert ws_patch.json()["default_currency"] == "INR"
    pdf_special = await client.get(f"/api/v1/invoices/{inv_id}/report?format=pdf", headers=headers_a)
    assert pdf_special.status_code == 200
    assert pdf_special.content.startswith(b"%PDF")


def test_supabase_config_and_pooler_url_normalization():
    from app.config import Settings

    s = Settings(
        DATABASE_URL="postgresql://postgres.proj:pw@aws-0-ap-northeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true",
        SUPABASE_URL="https://proj.supabase.co",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_test",
        SUPABASE_SECRET_KEY="sb_secret_test",
    )
    assert s.async_database_url == "postgresql+asyncpg://postgres.proj:pw@aws-0-ap-northeast-1.pooler.supabase.com:6543/postgres"
    assert "pgbouncer" not in s.sync_database_url
    assert s.is_supabase_configured is True
    assert s.supabase_public_key == "sb_publishable_test"
    assert s.supabase_admin_key == "sb_secret_test"
    assert s.resolved_supabase_jwks_url == "https://proj.supabase.co/auth/v1/.well-known/jwks.json"
