# FirstPass

**Supplier-owned multi-buyer invoice readiness, deterministic validation, and exception-resolution platform — powered by FastAPI, Next.js 15, PostgreSQL/Supabase, and an official Streamable HTTP MCP server.**

FirstPass separates **external AI reasoning** (performed in Claude or any MCP client) from **deterministic business rules, arithmetic checks, private storage, and audit persistence** (executed inside FirstPass with Python `Decimal` precision and **zero internal AI/LLM dependencies or AI API keys**).

---

## Live Deployment & Reviewer Quick Access

| Resource | URL / Details |
| :--- | :--- |
| **Live Web App (Frontend — Vercel)** | **[https://firstpass-volopay-gmp5.vercel.app](https://firstpass-volopay-gmp5.vercel.app)** |
| **Live MCP Server (Streamable HTTP — Render)** | **`https://firstpass-volopay.onrender.com/mcp`** |
| **Backend Health & Zero-AI Check** | **[https://firstpass-volopay.onrender.com/api/v1/health](https://firstpass-volopay.onrender.com/api/v1/health)** (`"ai_inside_app": false`) |
| **Interactive API Docs (Swagger)** | **[https://firstpass-volopay.onrender.com/docs](https://firstpass-volopay.onrender.com/docs)** |
| **Database & Private File Storage** | **Supabase PostgreSQL** (20 tables + RLS) & **Supabase Storage** (`firstpass-documents` private bucket) |

### Reviewer Test Accounts
| Workspace | Email | Password | Role |
| :--- | :--- | :--- | :--- |
| **Aureon Industrial Systems** *(Recommended)* | `nikitha7865@gmail.com` | `NikithaPass@2026!` | `OWNER` |
| **Northstar Components** *(Pre-seeded Demo)* | `demo@northstarcomponents.in` | `ChangeMe-Demo-2026!` | `OWNER` |

### Connect Claude to FirstPass MCP (30 Seconds)
1. **In Claude.ai (Web / Desktop):** Go to **Settings → Connectors → Add custom connector**:
   - **Name:** `FirstPass MCP`
   - **Server URL:** `https://firstpass-volopay.onrender.com/mcp`
   - **Sign-in method:** `API key` (`Authorization: Bearer`)
   - **API Key:** Generate a key anytime in **Settings → MCP Console** (`/settings/mcp`), or use the reviewer key for *Aureon Industrial Systems*: `fp_live_NB-ETPVjldm9mBUINU9NghGKBq9q4X56HCqJNjOKyiY`
   *(The `/mcp` middleware accepts both `Authorization: Bearer <key>` and `X-FirstPass-API-Key: <key>`.)*
2. **In Claude Code CLI:**
   ```bash
   claude mcp add --transport http firstpass "https://firstpass-volopay.onrender.com/mcp" --header "Authorization: Bearer <your_fp_live_key>"
   ```
3. **Try this prompt in Claude, then watch it appear live in the Web App:**
   > *"Use FirstPass MCP to list my buyers and purchase orders, then create an invoice INV-AUR-206 for Kaveri Precision Engineering against PO-AUR-102 for 10 units of TRV-04 at unit price 2000.00 (INR, 18% tax, invoice date 2026-12-13, due date 2027-01-27, GSTIN 29AABCN1234F1Z5), and run validation on it."*
   - Claude calls `list_buyers`, `list_purchase_orders`, `create_invoice_case`, and `run_invoice_validation`.
   - Open **[Invoices](https://firstpass-volopay-gmp5.vercel.app/invoices)** in the web app, inspect the blocked findings, edit the unit price to `1800.00`, upload the supporting PDFs, and re-validate to **`READY_FOR_SUBMISSION` (11/11 checks passed)**.

> **Note on Render Free Tier:** If the backend has been idle for 15+ minutes, the first request to `onrender.com` may take ~30–45 seconds to cold-start.

---

## Table of Contents

1. [Core Principles](#1-core-principles)
2. [Complete Feature Matrix](#2-complete-feature-matrix)
3. [Architecture & Flowcharts](#3-architecture--flowcharts)
   - [System Architecture](#31-system-architecture)
   - [Authentication, RBAC & Workspace Isolation Flow](#32-authentication-rbac--workspace-isolation-flow)
   - [Deterministic 11-Check Validation Pipeline](#33-deterministic-11-check-validation-pipeline)
   - [Invoice Lifecycle State Machine](#34-invoice-lifecycle-state-machine)
   - [Document Provenance & Field Inspection Flow](#35-document-provenance--field-inspection-flow)
   - [Claude + Streamable HTTP MCP Execution Flow](#36-claude--streamable-http-mcp-execution-flow)
   - [Database Entity-Relationship Schema (20 Tables)](#37-database-entity-relationship-schema-20-tables)
4. [Deterministic Validation Rules (11 Checks)](#4-deterministic-validation-rules-11-checks)
5. [MCP Server Tools (13 Tools)](#5-mcp-server-tools-13-tools)
6. [Web Application Pages & Capabilities](#6-web-application-pages--capabilities)
7. [REST API Reference](#7-rest-api-reference)
8. [Tech Stack & Project Structure](#8-tech-stack--project-structure)
9. [Local Quick Start](#9-local-quick-start)
10. [Production Deployment (Supabase + Render + Vercel)](#10-production-deployment-supabase--render--vercel)
11. [Testing & Verification](#11-testing--verification)

---

## 1. Core Principles

- **Zero AI Inside FirstPass:** No LLM, OCR, or embedding SDKs exist in the backend or frontend. Every check relies on pure `Decimal` arithmetic, normalized identifier matching, date comparisons, syntactic GSTIN verification, and SHA-256 integrity hashing.
- **Single Shared Service Layer:** Both the REST API (`/api/v1/*`) and the 13 MCP tools (`/mcp`) invoke the exact same service modules and `evaluate_invoice_validation` engine—ensuring identical validation outcomes from the UI and from Claude.
- **Strict Multi-Tenant Workspace Isolation:** Every business record carries `workspace_id`, every query scopes by `AuthContext.workspace_id`, and PostgreSQL Row Level Security (`0002_rls`) adds database-level isolation.
- **Honest Document Provenance:** Filenames mentioned by an MCP client (`source_document_names`) are stored separately as metadata and never satisfy buyer document rules; actual PDFs/images must be uploaded to FirstPass storage (`documents` table) and verified by SHA-256 hash.
- **Immutable Audit Trail:** Every validation run, finding resolution/waiver, field review decision, buyer rule version, readiness certificate, and MCP tool execution is preserved in append-only history tables.

---

## 2. Complete Feature Matrix

| Domain | Capabilities |
| :--- | :--- |
| **Invoice Lifecycle & Views** | 7-lane filter bar, List / Kanban Board / Card views, saved custom views per workspace/user, sorting, multi-select bulk validation (up to 25 invoices), overdue tracking, 5-step creation wizard with idempotency protection, inline editing with automatic total recalculation, and lifecycle transitions (`DRAFT` → `READY_FOR_SUBMISSION` → `SUBMITTED` → `ACKNOWLEDGED` → `PAID`, plus `DISPUTED` resolution loop). |
| **Deterministic Validation** | 11-check engine covering required fields, currency, buyer document rules, PO existence/validity, line matching (ID → SKU → unique description), remaining PO quantities, unit price tolerances (% and absolute), line/subtotal/tax/grand-total arithmetic, duplicate detection, GRN accepted quantities, date windows, and 15-char GSTIN syntax. |
| **Side-by-Side PDF Inspection** | Built-in `pdfjs-dist` PDF & image viewer with zoom, rotation, in-document text search, automatic text-to-field matching, dynamic SVG connector lines between PDF evidence and recorded fields, optimistic revision-locked field reviews (`accepted` / `review`), and document replacement preserving document IDs. |
| **Exception Center** | Prioritized queue ranked by severity and financial exposure (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`), assignment to workspace members, `FIXED` / `WAIVED` / `DISMISSED` audit workflows, role-gated critical error waivers (`OWNER`, `ADMIN`, `REVIEWER`), and resolution timelines. |
| **Buyer Rule Governance** | Per-buyer trade terms, accepted currency, configurable mandatory documents (`INVOICE_PDF`, `PURCHASE_ORDER`, `GOODS_RECEIPT`, `DELIVERY_PROOF`, `QUALITY_CERTIFICATE`, `SIGNED_INVOICE`, `OTHER`), price/quantity tolerances, submission instructions, and immutable `BuyerRuleVersion` snapshots. |
| **Purchase Orders & GRNs** | PO ledger with live billed/remaining quantity progress bars, multi-line PO creation and editing (protected against replacing GRN-linked lines), Goods Receipt Note (GRN) recording with accepted/rejected quantities, cancellation, and invoice line variance comparison (`/po-match`). |
| **Analytics, Certificates & Exports** | Multi-currency financial command center, monthly exposure waterfall, payment ageing, exception ageing, submission processing time, validation failure rate, buyer performance breakdown, Readiness Certificates (`FP-CERT-...`), ReportLab PDF evidence reports, and CSV exports (`outstanding`, `exceptions`, `buyer-summary`, `validation-history`). |
| **MCP Integration & Security** | Official MCP Python SDK v2 over Streamable HTTP (`/mcp`), DNS rebinding protection, peppered HMAC-SHA256 API keys (`fp_live_...`) with `read`/`write` scopes and optional expiry/revocation, interactive in-app MCP tool playground, and live execution history. |
| **Workspace & UX** | Multi-workspace switcher, global Command Palette (`⌘K` / `Ctrl+K`) searching invoices/POs/buyers, light & dark themes, Three.js interactive 3D login stage, React Flow validation pipeline graph, and responsive mobile-first layouts. |

---

## 3. Architecture & Flowcharts

### 3.1 System Architecture

```mermaid
flowchart TD
    User["Supplier Finance User"]
    Claude["Claude / External MCP Client"]
    WebUI["FirstPass Web App (Next.js 15)"]

    User -->|"Interacts in Browser"| WebUI
    User -->|"Attaches PDFs & Prompts"| Claude

    WebUI -->|"REST JSON + Bearer JWT / X-Workspace-Id"| APIRouters["FastAPI REST Routers (/api/v1/*)"]
    Claude -->|"Streamable HTTP + X-FirstPass-API-Key"| MCPMiddleware["McpAuthMiddleware (/mcp)"]
    MCPMiddleware --> MCPServer["MCPServer (13 Audited Tools)"]

    APIRouters --> Services["Shared Service Layer"]
    MCPServer --> Services

    Services --> Validator["Deterministic Validation Engine (Decimal)"]
    Services --> Storage["Storage Backend (Supabase / Local Signed)"]
    Services --> DB[("PostgreSQL / SQLite (20 Tables + RLS)")]
```

### 3.2 Authentication, RBAC & Workspace Isolation Flow

```mermaid
flowchart LR
    Req["Incoming Request"] --> Route{"Route Type"}

    Route -->|"/api/v1/*"| Bearer["Extract Bearer JWT"]
    Route -->|"/mcp"| ApiKey["Extract X-FirstPass-API-Key"]

    Bearer --> Mode{"LOCAL_DEV_MODE?"}
    Mode -->|"Yes: Local HS256"| LocalJWT["Verify Local HS256 JWT"]
    Mode -->|"Supabase Token"| SupaAuth["Verify HS256 / JWKS / Auth User"]

    LocalJWT --> MemberLookup["Query workspace_members by user_id & X-Workspace-Id"]
    SupaAuth --> MemberLookup
    MemberLookup -->|"Found"| AuthCtx["AuthContext (workspace_id, role, scopes)"]
    MemberLookup -->|"Missing"| Denied["403 Forbidden"]

    ApiKey --> HashKey["HMAC-SHA256 with Pepper"]
    HashKey --> KeyCheck{"Active, Unrevoked & Unexpired?"}
    KeyCheck -->|"Yes"| McpCtx["AuthContext (FINANCE_OPERATOR, key scopes)"]
    KeyCheck -->|"No"| Unauth["401 Unauthorized"]

    AuthCtx --> RBAC["Role & Scope Checks (OWNER / ADMIN / REVIEWER / OPERATOR)"]
    McpCtx --> RBAC
```

### 3.3 Deterministic 11-Check Validation Pipeline

```mermaid
flowchart TD
    Start(["POST /invoices/{id}/validate"]) --> C1["1. Required Fields & Currency"]
    C1 --> C2["2. Buyer Storage Documents"]
    C2 --> C3["3. Purchase Order Existence & Validity"]

    C3 --> C4["4. PO Line Matching (ID, SKU, Desc)"]
    C3 --> C7["7. Line, Tax, Subtotal & Total Arithmetic"]

    C4 --> C5["5. Billed vs Available PO Quantity"]
    C5 --> C6["6. Unit Price Tolerance (% & Abs)"]
    C6 --> C9["9. Goods Receipt (GRN) Accepted Quantity"]

    C7 --> C8["8. Duplicate Invoice Detection"]
    C9 --> C10["10. PO Date, Due Date & Age Window"]
    C8 --> C10
    C10 --> C11["11. Supplier GSTIN 15-Char Syntax"]

    C11 --> Tally{"Any ERROR Findings?"}
    Tally -->|"Yes"| Blocked["BLOCKED"]
    Tally -->|"No"| Warn{"Any WARNING Findings?"}
    Warn -->|"Yes"| Review["NEEDS_REVIEW"]
    Warn -->|"No"| Ready["READY_FOR_SUBMISSION"]
```

### 3.4 Invoice Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Create
    DRAFT --> BLOCKED: ERROR
    DRAFT --> NEEDS_REVIEW: WARNING
    DRAFT --> READY_FOR_SUBMISSION: Pass

    BLOCKED --> NEEDS_REVIEW: Resolve ERRORs
    BLOCKED --> READY_FOR_SUBMISSION: All fixed
    NEEDS_REVIEW --> BLOCKED: New ERROR
    NEEDS_REVIEW --> READY_FOR_SUBMISSION: All cleared

    READY_FOR_SUBMISSION --> BLOCKED: Revalidate fails
    READY_FOR_SUBMISSION --> SUBMITTED: Submit

    SUBMITTED --> ACKNOWLEDGED: Acknowledge
    SUBMITTED --> DISPUTED: Dispute
    ACKNOWLEDGED --> DISPUTED: Dispute
    DISPUTED --> READY_FOR_SUBMISSION: Fix & mark ready
    DISPUTED --> SUBMITTED: Resubmit

    ACKNOWLEDGED --> PAID: Record payment
    PAID --> [*]
```

### 3.5 Document Provenance & Field Inspection Flow

```mermaid
sequenceDiagram
    actor User as Finance User
    participant UI as Inspection UI & PdfViewer
    participant API as FastAPI Backend
    participant Store as Storage (Local / Supabase)
    participant DB as Database

    User->>UI: Upload PDF/Image (document_type)
    UI->>API: POST /api/v1/invoices/{id}/documents
    API->>API: Verify MIME, Magic Bytes & Size (max 10 MB)
    API->>Store: Store bytes at workspace-scoped path
    API->>DB: Save Document (sha256_hash) + ActivityEvent
    API-->>UI: 201 Created

    UI->>API: GET /documents/{docId}/content
    API->>Store: Read bytes & verify SHA-256 + byte length
    API-->>UI: Binary PDF/Image stream
    UI->>UI: Extract PDF text & match invoice fields

    UI->>API: GET /documents/{docId}/field-review
    API-->>UI: Current decisions + snapshot revision hash

    User->>UI: Mark fields Accepted / Review & click Save
    UI->>API: PUT /field-review (revision + decisions)
    API->>DB: Verify revision matches latest snapshot
    alt Snapshot & revision match
        API->>DB: Append INVOICE_FIELDS_REVIEWED ActivityEvent
        API-->>UI: 200 OK (new revision hash)
    else Stale revision or document replaced
        API-->>UI: 409 Conflict (Prompt reload)
    end
```

### 3.6 Claude + Streamable HTTP MCP Execution Flow

```mermaid
sequenceDiagram
    actor User as Supplier User
    participant Claude as Claude Chat
    participant Guard as McpAuthMiddleware
    participant MCP as FastAPI MCPServer
    participant Svc as Shared Services
    participant DB as Database

    User->>Claude: Attach invoice PDF & ask to prepare case
    Claude->>Claude: Extract invoice fields locally
    Claude->>Guard: POST /mcp (create_invoice_case + X-FirstPass-API-Key)
    Guard->>DB: Authenticate peppered HMAC-SHA256 key
    Guard->>MCP: Set current_mcp_auth context
    MCP->>Svc: invoice_service.create_invoice (with idempotency_key)
    Svc->>DB: Persist InvoiceCase + InvoiceLines + ActivityEvent
    MCP->>DB: audited_tool logs MCP_TOOL_EXECUTED
    MCP-->>Claude: Return invoice_id, case_url & storage_note

    Claude->>MCP: run_invoice_validation(invoice_id)
    MCP->>Svc: invoice_service.run_validation
    Svc-->>MCP: Return BLOCKED / NEEDS_REVIEW / READY_FOR_SUBMISSION
    MCP-->>Claude: Findings + link to FirstPass Web UI
```

### 3.7 Database Entity-Relationship Schema (20 Tables)

```mermaid
erDiagram
    workspaces ||--o{ workspace_members : has
    workspaces ||--o{ buyer_profiles : owns
    workspaces ||--o{ purchase_orders : owns
    workspaces ||--o{ invoice_cases : owns
    workspaces ||--o{ activity_events : logs
    workspaces ||--o{ mcp_api_keys : issues

    buyer_profiles ||--o| buyer_requirements : configures
    buyer_profiles ||--o{ buyer_document_requirements : mandates
    buyer_profiles ||--o{ buyer_rule_versions : versions
    buyer_profiles ||--o{ purchase_orders : places
    buyer_profiles ||--o{ invoice_cases : receives

    purchase_orders ||--o{ purchase_order_lines : contains
    purchase_orders ||--o{ goods_receipts : receives
    purchase_orders ||--o{ invoice_cases : backs
    goods_receipts ||--o{ goods_receipt_lines : details

    invoice_cases ||--o{ invoice_lines : itemizes
    invoice_cases ||--o{ documents : stores
    invoice_cases ||--o{ validation_runs : executes
    invoice_cases ||--o{ readiness_certificates : earns

    validation_runs ||--o{ validation_findings : produces
    validation_findings ||--o{ finding_resolutions : tracks
```

*(Plus `local_users` for local development mode without external Supabase Auth.)*

---

## 4. Deterministic Validation Rules (11 Checks)

Every validation run persists its check breakdown in `validation_runs.check_results`:

| # | Check Key | Category | Deterministic Rule |
| :---: | :--- | :--- | :--- |
| **1** | `required_fields` | `REQUIRED_FIELDS` | Non-empty invoice number & supplier name, active buyer profile, currency matching buyer's `accepted_currency`, and ≥ 1 line item. |
| **2** | `buyer_documents` | `BUYER_REQUIREMENTS` | Uploaded files in `documents` must satisfy `requires_delivery_proof`, `requires_quality_certificate`, `requires_signed_invoice`, and `buyer_document_requirements`. |
| **3** | `purchase_order_existence` | `PURCHASE_ORDER` | PO linked when `requires_po=true`, belongs to the same buyer/workspace, status is not `CANCELLED` (warns if `CLOSED`), matching currency, and `invoice_date <= valid_until`. |
| **4** | `po_line_matching` | `PO_MATCHING` | Deterministic match by explicit `purchase_order_line_id` → exact normalized `item_code` → unique normalized `description`. |
| **5** | `quantity_comparison` | `QUANTITY_CHECK` | Positive line quantities; cumulative invoice quantity + previously billed non-draft/non-blocked quantity must stay within `ordered_quantity * (1 + quantity_tolerance_percent / 100)`. |
| **6** | `price_comparison` | `PRICE_CHECK` | `abs(invoice_unit_price - po_unit_price)` must be within `max(price_tolerance_absolute, po_unit_price * price_tolerance_percent / 100)`. |
| **7** | `invoice_arithmetic` | `ARITHMETIC` | `Decimal` verification (≤ `0.05` rounding tolerance) across line tax, line total, invoice `subtotal`, invoice `tax_amount`, and grand `total_amount`. |
| **8** | `duplicate_detection` | `DUPLICATE_CHECK` | Rejects duplicate `(workspace_id, buyer_id, normalized_invoice_number, normalized_supplier_name)` across existing cases. |
| **9** | `goods_receipt_comparison` | `GOODS_RECEIPT` | Ensures GRN exists when `requires_grn=true` and cumulative billed quantities do not exceed GRN `accepted_quantity` (+ quantity tolerance). |
| **10** | `date_validation` | `DATE_CHECK` | Enforces `invoice_date >= po_date`, `due_date >= invoice_date`, and warns if invoice age exceeds `invoice_date_window_days`. |
| **11** | `gstin_check` | `GSTIN_CHECK` | Enforces presence when `requires_gstin=true` and validates 15-character GSTIN syntactic pattern (no external government API calls). |

---

## 5. MCP Server Tools (13 Tools)

Exposed over **Streamable HTTP** at `POST /mcp` (authenticated via `X-FirstPass-API-Key`) and testable directly inside **Settings → MCP Console**:

| Tool Name | Scope | Purpose |
| :--- | :---: | :--- |
| `list_buyers` | `read` | List active buyer profiles with optional search query. |
| `get_buyer_requirements` | `read` | Fetch validation flags, price/quantity tolerances, date window, and required documents. |
| `list_purchase_orders` | `read` | Search/filter workspace purchase orders by buyer or PO number. |
| `get_purchase_order` | `read` | Inspect PO lines, billed vs remaining quantities, and GRNs. |
| `create_invoice_case` | `write` | Transactionally create an invoice + lines with `idempotency_key` deduplication. |
| `run_invoice_validation` | `write` | Execute the 11-check deterministic engine and store findings. |
| `get_invoice_case` | `read` | Retrieve full invoice details, open findings, and uploaded storage documents. |
| `list_invoice_cases` | `read` | Filter invoice cases by buyer, status, date range, or invoice number. |
| `update_invoice_case` | `write` | Update controlled header fields (`invoice_date`, `due_date`, `notes`) or line items. |
| `resolve_invoice_finding` | `write` | Mark an open finding `FIXED` with a mandatory audit justification. |
| `get_submission_checklist` | `read` | Compare required vs uploaded storage documents, blockers, and warnings. |
| `generate_invoice_evidence_report` | `read` | Generate full JSON readiness evidence + PDF report endpoint URL. |
| `mark_ready_for_submission` | `write` | Transition invoice to `READY_FOR_SUBMISSION` when zero blockers/warnings remain. |

---

## 6. Web Application Pages & Capabilities

| Route | View / Feature |
| :--- | :--- |
| `/` & `/login` | Split-screen authentication with fixed Three.js 3D orbital network stage, **Sign In**, **Create Account** (self-provisions workspace), password visibility toggle, and 1-click **Fill demo credentials**. |
| `/dashboard` | Financial overview command center: currency switcher, period filters (`3M`, `6M`, `1Y`, `All`), 4 animated KPI sparkline cards, value & payment area chart, status donut, monthly volume bar/line chart, exception categories, and recent activity. |
| `/invoices` | 7-lane status strip, search & buyer filter, **List** / **Board (Kanban)** / **Cards** display modes, local saved views, bulk validation (up to 25), and instant evidence PDF download. |
| `/invoices/new` | 5-step guided wizard (`Invoice info` → `Purchase order` → `Line items` → `Documents` → `Review`) with auto-populated PO lines, live tax/total preview, drag-and-drop files, and optional immediate validation. |
| `/invoices/[id]` | 5 tabs: **Document inspection** (PDF viewer + SVG evidence lines + optimistic field review), **Findings** (resolve/waive modals), **PO match** (line-by-line price/qty diff), **Validation workflow** (React Flow dependency graph), and **Run history**; plus lifecycle buttons (`Issue certificate`, `Mark submitted`, `Record acknowledgement`, `Mark disputed`, `Resubmit`, `Record payment`). |
| `/exceptions` | Prioritized exception queue (`All open`, `Critical`, `High`, `Medium`, `Low`, `Assigned to me`, `Unassigned`, `Resolved`, `Waived`), inline buyer rules, reviewer assignment, revalidation, and resolve/waive workflows. |
| `/buyers` & `/buyers/[id]` | Counterparty directory, creation modal, buyer archive, configurable validation rules/tolerances/required documents, linked POs & invoices, and immutable rule version audit log. |
| `/purchase-orders` & `/purchase-orders/[id]` | PO ledger with quantity utilization progress bars, PO creation modal, line utilization breakdown, Goods Receipt (GRN) recording modal, cancellation, and linked invoice comparison. |
| `/documents` | Workspace evidence library with XHR progress upload, buyer/type/search filters, inline PDF/image preview, SHA-256 fingerprint inspection, file replacement (preserving ID), and deletion. |
| `/reports` | Multi-currency analytics (`Monthly invoice trends`, `Exposure waterfall`, `Payment ageing`, `Exception ageing`, `Processing time`, `Validation failure rate`, `Buyer performance`), filtered trend CSV export, print stylesheet, and workspace CSV exports. |
| `/activity` | Searchable, actor- and date-filterable workspace audit log grouped by day with expandable JSON event metadata and direct deep links. |
| `/settings` & `/settings/mcp` | Organization profile, workspace members & RBAC roles, Light/Dark theme switcher, interactive 13-tool MCP playground with schemas, API key generator/revoker, and MCP execution history. |

---

## 7. REST API Reference

<details>
<summary>Expand all FastAPI endpoints (<code>/healthz</code>, <code>/api/v1/*</code>, <code>/mcp</code>)</summary>

| Group | Method & Path | Description |
| :--- | :--- | :--- |
| **Health** | `GET /healthz`, `GET /api/v1/health` | Liveness & DB connectivity + MCP endpoint check |
| **Auth & Workspace** | `POST /api/v1/auth/login` | Login (local JWT or Supabase password grant) |
| | `POST /api/v1/auth/register` | Register user & isolated workspace (`LOCAL_DEV_MODE`) |
| | `GET /api/v1/auth/me` | Current user & workspace context |
| | `GET /api/v1/workspaces` | List workspaces accessible to user |
| | `GET /api/v1/workspace`, `PATCH /api/v1/workspace` | Read/update workspace profile (Admin/Owner) |
| | `GET /api/v1/workspace/members` | List workspace members & roles |
| **Search & Analytics** | `GET /api/v1/search` | Global Command Palette search (`invoices`, `buyers`, `purchase_orders`) |
| | `GET /api/v1/dashboard/summary` | KPI totals, status distribution, monthly trend, attention queue |
| | `GET /api/v1/dashboard/analytics` | Overdue counts, buyer performance, aging buckets, exception breakdown |
| | `GET /api/v1/dashboard/recent-activity` | Latest workspace events |
| | `GET /api/v1/reports/analytics` | Multi-currency filtered financial analytics |
| **Buyers** | `GET /api/v1/buyers`, `POST /api/v1/buyers` | List or create buyer + initial rules |
| | `GET`, `PATCH`, `DELETE /api/v1/buyers/{buyer_id}` | Inspect, update, or archive/delete buyer |
| | `GET`, `PUT /api/v1/buyers/{buyer_id}/requirements` | Get or update validation rules (creates `BuyerRuleVersion`) |
| | `GET /api/v1/buyers/{buyer_id}/rule-versions` | List immutable rule configuration history |
| **Purchase Orders & GRNs** | `GET`, `POST /api/v1/purchase-orders` | List or create PO with line items |
| | `GET`, `PATCH /api/v1/purchase-orders/{po_id}` | Inspect or update PO & lines |
| | `POST /api/v1/purchase-orders/{po_id}/goods-receipts` | Record GRN with accepted/rejected line quantities |
| **Invoices & Validation** | `GET`, `POST /api/v1/invoices` | List/filter or create invoice case (idempotent) |
| | `GET`, `PATCH /api/v1/invoices/{invoice_id}` | Inspect or update invoice header & lines |
| | `POST /api/v1/invoices/bulk-validate` | Validate up to 25 invoices in one request |
| | `POST /api/v1/invoices/{invoice_id}/validate` | Run 11-check validation engine |
| | `GET /api/v1/invoices/{invoice_id}/validation-runs` | Historical validation runs |
| | `GET /api/v1/invoices/{invoice_id}/findings` | Findings from latest run |
| | `GET /api/v1/invoices/{invoice_id}/validation-compare` | Diff between latest two runs |
| | `GET /api/v1/invoices/{invoice_id}/checklist` | Submission document & readiness checklist |
| | `GET /api/v1/invoices/{invoice_id}/po-match` | Line-level PO price/quantity comparison |
| | `POST /api/v1/invoices/{invoice_id}/findings/{finding_id}/resolve` | Mark finding `FIXED` |
| | `POST /api/v1/invoices/{invoice_id}/findings/{finding_id}/waive` | Mark finding `WAIVED` (critical errors require `OWNER`/`ADMIN`/`REVIEWER`) |
| | `POST /api/v1/invoices/{invoice_id}/mark-ready` / `mark-submitted` / `mark-acknowledged` / `mark-disputed` / `mark-paid` | Enforced invoice state transitions |
| | `GET`, `POST /api/v1/invoices/{invoice_id}/certificate` | Fetch or issue Readiness Certificate |
| **Exceptions & Activity** | `GET /api/v1/exceptions` | Prioritized exception queue (`ALL` / `OPEN` / `RESOLVED` / `WAIVED`) |
| | `PUT /api/v1/exceptions/{finding_id}/assignment` | Assign or unassign open exception |
| | `GET /api/v1/activity` | Workspace activity audit feed |
| **Documents** | `GET /api/v1/documents` | List workspace documents |
| | `GET`, `POST /api/v1/invoices/{invoice_id}/documents` | List or upload evidence document (PDF/JPEG/PNG/WEBP ≤ 10 MB) |
| | `GET`, `PUT /api/v1/documents/{document_id}/content` | Stream verified file or replace file |
| | `GET /api/v1/documents/{document_id}/download-url` | Generate signed download URL |
| | `GET /api/v1/documents/local-download` | Serve HMAC-signed local storage file |
| | `DELETE /api/v1/documents/{document_id}` | Delete document & storage object |
| | `GET`, `PUT /api/v1/invoices/{invoice_id}/documents/{document_id}/field-review` | Revision-locked side-by-side field inspection state |
| **Reports & Exports** | `GET /api/v1/invoices/{invoice_id}/report?format=json\|pdf` | Evidence report JSON or ReportLab PDF |
| | `GET /api/v1/reports/outstanding\|exceptions\|buyer-summary\|validation-history` | Workspace JSON or `?format=csv` exports |
| **MCP Settings & Server** | `GET /api/v1/mcp/info` | Endpoint metadata + 13 tool JSON schemas |
| | `GET`, `POST /api/v1/mcp/keys`, `POST /api/v1/mcp/keys/{id}/revoke` | Manage workspace MCP API keys |
| | `POST /api/v1/mcp/playground` | Execute any MCP tool from the web console |
| | `POST/GET /mcp` | Official Streamable HTTP MCP transport |

</details>

---

## 8. Tech Stack & Project Structure

- **Backend:** Python 3.11+, FastAPI, SQLAlchemy 2.0 (Async), Alembic, Pydantic v2, `mcp` Python SDK v2 (`2.3.0+`), ReportLab, `asyncpg` / `psycopg2` / `aiosqlite`, `python-jose`, `passlib`.
- **Frontend:** Next.js 15.5, React 19, TypeScript, Tailwind CSS, TanStack Query, TanStack Table, React Hook Form + Zod, Radix UI, Framer Motion, Three.js / React Three Fiber, Recharts, React Flow (`@xyflow/react`), `pdfjs-dist`.

```text
volopay/
├── backend/
│   ├── alembic.ini
│   ├── Dockerfile
│   ├── pyproject.toml
│   └── app/
│       ├── config.py              # Settings, Postgres/SQLite DSN normalization, Supabase key aliases
│       ├── database.py            # Async engine & session factory (SQLite FK + PgBouncer support)
│       ├── dependencies.py        # JWT / Supabase token verification & workspace membership
│       ├── main.py                # FastAPI app, CORS, health routes & /mcp mount
│       ├── mcp/                   # Official MCPServer (13 audited tools) & X-FirstPass-API-Key guard
│       ├── migrations/            # Alembic migrations (c6c0af94f36b, 0002_rls, 0003_enterprise, 0004)
│       ├── models/                # 20 SQLAlchemy ORM models
│       ├── reports/               # Deterministic ReportLab PDF generator
│       ├── routers/               # REST API endpoints
│       ├── schemas/               # Pydantic v2 request/response schemas
│       ├── security/              # Password hashing, JWT, JWKS verification & MCP key HMAC
│       ├── services/              # Shared business logic (invoices, buyers, POs, docs, reports, field review)
│       ├── storage/               # Private storage backends (Local HMAC-signed & Supabase Storage)
│       ├── tests/                 # Validation engine, API isolation, and live MCP Streamable HTTP tests
│       └── validators/            # Pure Decimal 11-check deterministic validation engine
├── frontend/
│   ├── app/                       # Next.js App Router pages & page-scoped CSS modules
│   ├── components/                # AppShell, CommandPalette, PdfViewer, InvoiceInspection, ValidationPipelineFlow
│   ├── lib/                       # API fetch wrapper, AuthProvider, ThemeProvider, formatters
│   └── types/                     # TypeScript domain interfaces
├── scripts/
│   ├── create_demo_user.py        # Idempotent demo user & workspace provisioning
│   └── seed_demo.py               # Realistic buyers, POs, GRNs, invoices & demo PDFs
├── demo_assets/                   # Generated sample PDFs (PO-101, GRN-101, INV-104, Delivery Proof)
├── docs/                          # Supplemental architecture, schema & MCP guides
├── .env.example                   # Environment variable template
└── render.yaml                    # Render Docker blueprint
```

---

## 9. Local Quick Start

Run FirstPass locally in under 2 minutes with zero external services required (uses SQLite + local signed storage).

### 1. Start the Backend

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"

# Apply database migrations (creates backend/firstpass_local.db)
.venv/bin/alembic upgrade head

# Seed demo workspace, buyers, POs, GRNs, invoices & PDFs
.venv/bin/python ../scripts/seed_demo.py

# Run FastAPI + MCP server
.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Start the Frontend

In a second terminal:

```bash
cd frontend
npm install

# Optional if backend is not on http://localhost:8000:
# echo "NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000" > .env.local

npm run dev -- --hostname 127.0.0.1 --port 3000
```

### 3. Sign In with Demo Credentials

Open **http://127.0.0.1:3000** and click **Fill demo credentials**:
- **Email:** `demo@northstarcomponents.in`
- **Password:** `ChangeMe-Demo-2026!`
- **Workspace:** `Northstar Components` (`OWNER` role)

---

## 10. Production Deployment (Supabase + Render + Vercel)

1. **Supabase (Database, Auth & Private Storage):**
   - Create a private storage bucket named `firstpass-documents`.
   - Set `DATABASE_URL` to your Supabase Postgres pooler or direct connection string (`?pgbouncer=true` is stripped automatically for `asyncpg` and `psycopg2`).
   - Run `alembic upgrade head` against your Supabase Postgres database (automatically enables Row Level Security via `0002_rls`).
   - Configure `SUPABASE_URL` plus either `SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_PUBLISHABLE_KEY`/`SUPABASE_SECRET_KEY` (and optionally `SUPABASE_JWKS_URL` or `SUPABASE_JWT_SECRET`).
2. **Backend (Render via [render.yaml](file:///Users/likhith/Codes%20-%20Github./volopay/render.yaml)):**
   - Deploys `backend/Dockerfile`, runs `alembic upgrade head`, and starts Uvicorn on `$PORT`.
   - Set `LOCAL_DEV_MODE=false`, `FRONTEND_URL`, `BACKEND_URL`, `MCP_ALLOWED_HOSTS`, and a random 64-char hex `MCP_API_KEY_PEPPER`.
3. **Frontend (Vercel via [vercel.json](file:///Users/likhith/Codes%20-%20Github./volopay/frontend/vercel.json)):**
   - Set Root Directory to `frontend` and configure `NEXT_PUBLIC_API_BASE_URL` to your Render backend URL.
4. **Connect Claude via MCP:**
   - Open **Settings → MCP Console**, generate an API key (`fp_live_...`), and add `https://<your-backend>/mcp` as a Custom Connector in Claude with header `X-FirstPass-API-Key`.

---

## 11. Testing & Verification

### Backend Test Suite (10 Tests)

```bash
cd backend
.venv/bin/pytest -v
```

Covers:
- **Deterministic Validation (`test_validation_engine.py`):** Clean pass, unit price & missing document blocks, tolerance pass, cumulative quantity over-billing, missing/exceeded GRNs, line/tax/subtotal/total arithmetic, duplicate invoice detection, GSTIN format checks, and buyer-specific document rules.
- **REST API & Multi-Tenant Isolation (`test_api_and_security.py`):** Auth, buyers, POs, GRNs, invoice CRUD & patching, finding resolution/waiver RBAC, superseded finding & stale report isolation, field-review optimistic locking, document replacement, PDF/CSV generation, and cross-workspace 404 isolation.
- **Live MCP Streamable HTTP (`test_mcp_streamable_http.py`):** Key creation, 401 enforcement, official MCP client session connecting to `/mcp`, all 13 tools, idempotent creation, validation, UI fix + upload cycle, checklist verification, and immediate post-revocation denial.

### Frontend Checks

```bash
cd frontend
npm run typecheck
npm run build
```
