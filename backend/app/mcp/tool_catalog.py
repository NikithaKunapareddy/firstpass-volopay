MCP_TOOLS_CATALOG = [
    {
        "name": "list_buyers",
        "scope": "read",
        "description": "List active buyer profiles in the authenticated workspace with optional search.",
    },
    {
        "name": "get_buyer_requirements",
        "scope": "read",
        "description": "Retrieve buyer-specific invoice validation rules, tolerances, and document requirements.",
    },
    {
        "name": "list_purchase_orders",
        "scope": "read",
        "description": "List purchase orders by buyer or PO number search.",
    },
    {
        "name": "get_purchase_order",
        "scope": "read",
        "description": "Retrieve full PO details, line items, billed quantities, remaining quantities, and GRNs.",
    },
    {
        "name": "create_invoice_case",
        "scope": "write",
        "description": "Create a real invoice case and line items transactionally with idempotency protection.",
    },
    {
        "name": "run_invoice_validation",
        "scope": "write",
        "description": "Run the deterministic 11-check invoice validation engine and persist findings.",
    },
    {
        "name": "get_invoice_case",
        "scope": "read",
        "description": "Retrieve full invoice header, lines, latest validation findings, and uploaded documents.",
    },
    {
        "name": "list_invoice_cases",
        "scope": "read",
        "description": "Search and filter invoice cases by buyer, status, date range, or invoice number.",
    },
    {
        "name": "update_invoice_case",
        "scope": "write",
        "description": "Update controlled invoice header and line fields (dates, quantity, unit price, description, SKU, notes).",
    },
    {
        "name": "resolve_invoice_finding",
        "scope": "write",
        "description": "Record an authorised resolution for an invoice validation finding with an audit reason.",
    },
    {
        "name": "get_submission_checklist",
        "scope": "read",
        "description": "Inspect required vs uploaded storage documents, blockers, warnings, and readiness state.",
    },
    {
        "name": "generate_invoice_evidence_report",
        "scope": "read",
        "description": "Generate an invoice evidence report from actual database records with PDF download endpoint.",
    },
    {
        "name": "mark_ready_for_submission",
        "scope": "write",
        "description": "Transition an invoice to READY_FOR_SUBMISSION only when zero unresolved blockers or warnings remain.",
    },
]
