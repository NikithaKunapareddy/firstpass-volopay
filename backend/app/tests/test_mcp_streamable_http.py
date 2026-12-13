import json
import socket
import threading
import time
import uvicorn
import httpx
import pytest
from mcp.client.session import ClientSession
from mcp.client.streamable_http import streamable_http_client

from app.main import app
from app.tests.test_api_and_security import _create_workspace_user


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def live_server_url():
    port = _free_port()
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 10
    while time.time() < deadline:
        try:
            r = httpx.get(f"{url}/healthz", timeout=1.0, trust_env=False)
            if r.status_code == 200:
                break
        except Exception:
            time.sleep(0.1)
    yield url
    server.should_exit = True
    thread.join(timeout=5)


@pytest.mark.asyncio
async def test_mcp_auth_and_end_to_end_demo_flow(live_server_url: str):
    ws_id, _, token = await _create_workspace_user("mcp-owner@test.in", "Northstar MCP Test", "OWNER")
    auth_headers = {"Authorization": f"Bearer {token}"}

    async with httpx.AsyncClient(base_url=live_server_url, trust_env=False) as http:
        # Setup buyer & PO via REST
        buyer_resp = await http.post(
            "/api/v1/buyers",
            headers=auth_headers,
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

        po_resp = await http.post(
            "/api/v1/purchase-orders",
            headers=auth_headers,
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

        await http.post(
            f"/api/v1/purchase-orders/{po_id}/goods-receipts",
            headers=auth_headers,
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

        # Create MCP API Key
        key_resp = await http.post(
            "/api/v1/mcp/keys",
            headers=auth_headers,
            json={"name": "Claude Demo Connector", "scopes": ["read", "write"]},
        )
        assert key_resp.status_code == 201
        key_id = key_resp.json()["id"]
        raw_key = key_resp.json()["raw_key"]

        # Security check: unauthenticated & invalid MCP calls must return 401
        r_no_key = await http.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
        assert r_no_key.status_code == 401
        r_bad_key = await http.post(
            "/mcp",
            headers={"X-FirstPass-API-Key": "fp_live_invalid"},
            json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
        )
        assert r_bad_key.status_code == 401

        # Connect real MCP Streamable HTTP client
        mcp_url = f"{live_server_url}/mcp"
        async with httpx.AsyncClient(headers={"X-FirstPass-API-Key": raw_key}, timeout=15.0, trust_env=False) as mcp_http:
            async with streamable_http_client(mcp_url, http_client=mcp_http) as (read_stream, write_stream):
                async with ClientSession(read_stream, write_stream) as session:
                    await session.initialize()
                    tools_res = await session.list_tools()
                    tool_names = {t.name for t in tools_res.tools}
                    assert len(tool_names) == 13
                    assert "create_invoice_case" in tool_names
                    assert "run_invoice_validation" in tool_names

                    # Scene 1: Claude creates INV-104 with INR 550 and runs validation
                    create_res = await session.call_tool(
                        "create_invoice_case",
                        {
                            "buyer_id": buyer_id,
                            "po_id": po_id,
                            "invoice_number": "INV-104",
                            "supplier_name": "Northstar Components",
                            "invoice_date": "2026-12-12",
                            "currency": "INR",
                            "subtotal": "55000.00",
                            "tax_amount": "0.00",
                            "total_amount": "55000.00",
                            "idempotency_key": "claude-demo-inv-104",
                            "source_document_names": ["inv-104-original.pdf", "po-101.pdf"],
                            "lines": [
                                {
                                    "po_line_id": po_line_id,
                                    "item_code": "ICU-01",
                                    "description": "Industrial Control Unit",
                                    "quantity": "100",
                                    "unit_price": "550.00",
                                }
                            ],
                        },
                    )
                    created_data = json.loads(create_res.content[0].text)
                    assert created_data["ok"] is True
                    invoice_id = created_data["invoice_id"]

                    # Idempotency retry returns same invoice
                    retry_res = await session.call_tool(
                        "create_invoice_case",
                        {
                            "buyer_id": buyer_id,
                            "po_id": po_id,
                            "invoice_number": "INV-104",
                            "supplier_name": "Northstar Components",
                            "invoice_date": "2026-12-12",
                            "idempotency_key": "claude-demo-inv-104",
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
                    assert json.loads(retry_res.content[0].text)["invoice_id"] == invoice_id

                    val_res = await session.call_tool("run_invoice_validation", {"invoice_id": invoice_id})
                    val_data = json.loads(val_res.content[0].text)
                    assert val_data["overall_result"] == "BLOCKED"
                    assert any(f["finding_code"] == "UNIT_PRICE_MISMATCH" for f in val_data["findings"])

        # Scene 3 & 4: Website edits price to 500, uploads delivery proof, revalidates
        await http.patch(
            f"/api/v1/invoices/{invoice_id}",
            headers=auth_headers,
            json={
                "lines": [
                    {
                        "po_line_id": po_line_id,
                        "item_code": "ICU-01",
                        "description": "Industrial Control Unit",
                        "quantity": "100",
                        "unit_price": "500.00",
                    }
                ]
            },
        )
        await http.post(
            f"/api/v1/invoices/{invoice_id}/documents",
            headers=auth_headers,
            data={"document_type": "DELIVERY_PROOF"},
            files={"file": ("delivery-proof-inv-104.pdf", b"%PDF-1.4 dp", "application/pdf")},
        )
        reval = await http.post(f"/api/v1/invoices/{invoice_id}/validate", headers=auth_headers)
        assert reval.json()["overall_status"] == "READY_FOR_SUBMISSION"

        # Scene 5: Claude checks updated status & evidence report
        async with httpx.AsyncClient(headers={"X-FirstPass-API-Key": raw_key}, timeout=15.0, trust_env=False) as mcp_http:
            async with streamable_http_client(mcp_url, http_client=mcp_http) as (read_stream, write_stream):
                async with ClientSession(read_stream, write_stream) as session:
                    await session.initialize()
                    get_res = await session.call_tool("get_invoice_case", {"invoice_id": invoice_id})
                    get_data = json.loads(get_res.content[0].text)
                    assert get_data["status"] == "READY_FOR_SUBMISSION"
                    assert len(get_data["uploaded_documents_in_storage"]) == 1

                    checklist_res = await session.call_tool("get_submission_checklist", {"invoice_id": invoice_id})
                    assert json.loads(checklist_res.content[0].text)["is_ready_for_submission"] is True

        # Revoke key & verify immediate denial
        rev_resp = await http.post(f"/api/v1/mcp/keys/{key_id}/revoke", headers=auth_headers)
        assert rev_resp.status_code == 200
        r_revoked = await http.post(
            "/mcp",
            headers={"X-FirstPass-API-Key": raw_key},
            json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
        )
        assert r_revoked.status_code == 401
