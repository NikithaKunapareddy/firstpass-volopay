# Connecting Claude to FirstPass (Remote MCP Setup Guide)

FirstPass implements a real **Model Context Protocol (MCP)** server using the official **MCP Python SDK v2** (`mcp==2.3.0`) over **Streamable HTTP**.

## 1. Endpoint & Authentication

- **MCP Endpoint URL**: `https://<YOUR-BACKEND-DOMAIN>/mcp`
- **Transport**: Streamable HTTP (not legacy SSE)
- **Authentication Header**: `X-FirstPass-API-Key: <YOUR_GENERATED_KEY>`
- **DNS Rebinding Protection**: Make sure `MCP_ALLOWED_HOSTS` (or `BACKEND_URL`) in backend environment variables includes your public backend domain (e.g. `firstpass-api.onrender.com`).

## 2. Generate a Workspace MCP API Key

1. Log in to the FirstPass web app (`https://<YOUR-FRONTEND-DOMAIN>/login`).
2. Open **Connect Claude / MCP** (`/settings/mcp`) in the left sidebar.
3. Click **Generate MCP API Key**, give it a name (e.g. `Claude Custom Connector`), and submit.
4. Copy the generated `fp_live_...` key immediately. It is displayed only once; FirstPass stores only a peppered SHA-256 hash.

## 3. Add FirstPass as a Custom Connector in Claude

1. Open Claude (`claude.ai` or Claude Desktop with Connectors enabled).
2. Navigate to **Customize -> Connectors** (or **Settings -> Connectors**).
3. Click **Add custom connector**.
4. Enter:
   - **Name**: `FirstPass`
   - **Remote MCP Server URL**: `https://<YOUR-BACKEND-DOMAIN>/mcp`
5. Under authentication, choose **API Key / Custom Header**:
   - **Header Name**: `X-FirstPass-API-Key`
   - **Header Value**: Paste your `fp_live_...` key.
6. Save and toggle the connector **Enabled**.
7. Verify that Claude discovers all **13 FirstPass tools**:
   - `list_buyers`, `get_buyer_requirements`, `list_purchase_orders`, `get_purchase_order`,
   - `create_invoice_case`, `run_invoice_validation`, `get_invoice_case`, `list_invoice_cases`,
   - `update_invoice_case`, `resolve_invoice_finding`, `get_submission_checklist`,
   - `generate_invoice_evidence_report`, `mark_ready_for_submission`.

## 4. Document Handling Note

Claude reads PDFs or images attached directly in the Claude chat using Claude's own capabilities, extracts structured fields, and passes them to `create_invoice_case`. To satisfy FirstPass's private document storage rules (such as `DELIVERY_PROOF`), upload the actual PDF/image files through the FirstPass website (`/invoices/[id]`).

## 5. Testing Locally with MCP Inspector

With the backend running on `http://localhost:8000`:

```bash
npx @modelcontextprotocol/inspector
```

In the MCP Inspector UI:
- Transport Type: **Streamable HTTP**
- URL: `http://localhost:8000/mcp`
- Custom Headers: `X-FirstPass-API-Key: <your-key>`
- Click **Connect** -> **List Tools** -> test `list_buyers`.
