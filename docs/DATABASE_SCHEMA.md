# FirstPass Database Schema

All tables use `UUID` primary keys, UTC timestamps (`TIMESTAMPTZ`), and `NUMERIC` columns for monetary values and quantities (never floating-point types). Every business table is scoped by `workspace_id`.

## Tables

1. **`workspaces`**: Supplier organizations (`id`, `name`, `legal_name`, `gstin`, `country`, `default_currency`, `created_at`, `updated_at`).
2. **`workspace_members`**: Maps users (`user_id`) to workspaces with RBAC roles (`OWNER`, `ADMIN`, `FINANCE_OPERATOR`, `REVIEWER`, `VIEWER`). Unique `(workspace_id, user_id)`.
3. **`local_users`**: Used only when `LOCAL_DEV_MODE=true` for local dev login without external Supabase credentials.
4. **`buyer_profiles`**: Corporate customer records (`name`, `legal_name`, `gstin`, `address`, `contact_name`, `contact_email`, `payment_terms_days`, `default_currency`, `notes`, `is_active`).
5. **`buyer_requirements`**: Configurable per-buyer invoice rules (`requires_po`, `requires_grn`, `requires_delivery_proof`, `requires_quality_certificate`, `requires_signed_invoice`, `requires_gstin`, `requires_valid_po_date`, `price_tolerance_percent`, `price_tolerance_absolute`, `quantity_tolerance_percent`, `invoice_date_window_days`, `accepted_currency`, `submission_instructions`, `additional_requirements_json`).
6. **`buyer_document_requirements`**: Additional per-buyer required document types (`document_type`, `is_required`, `description`).
7. **`purchase_orders`**: Buyer purchase orders with unique constraint on `(workspace_id, buyer_id, normalized_po_number)`.
8. **`purchase_order_lines`**: PO line items (`item_code`, `description`, `ordered_quantity`, `unit_price`, `tax_rate`, `discount_amount`).
9. **`goods_receipts`**: Recorded GRNs linked to a purchase order (`grn_number`, `received_date`, `status`).
10. **`goods_receipt_lines`**: Accepted/rejected quantities per `purchase_order_line_id`.
11. **`invoice_cases`**: Core invoice case headers with duplicate protection constraint on `(workspace_id, buyer_id, normalized_invoice_number, normalized_supplier_name)` and idempotency protection on `(workspace_id, idempotency_key)`.
12. **`invoice_lines`**: Line items with optional `purchase_order_line_id`, `quantity`, `unit_price`, `discount_amount`, `tax_rate`, `tax_amount`, `line_total`.
13. **`documents`**: Private storage metadata (`document_type`, `file_name`, `storage_path`, `mime_type`, `file_size`, `sha256_hash`, `uploaded_by`).
14. **`validation_runs`**: Historical validation execution summary (`run_number`, `overall_status`, `total_checks`, `passed_checks`, `failed_checks`, `warning_checks`, `started_at`, `completed_at`).
15. **`validation_findings`**: Individual discrepancies/notices (`finding_code`, `category`, `severity`, `title`, `description`, `field_name`, `expected_value`, `actual_value`, `status`).
16. **`finding_resolutions`**: Audit trail of `FIXED`, `WAIVED`, or `DISMISSED` decisions with mandatory reason and resolver user ID.
17. **`activity_events`**: Immutable audit timeline across all workspace entities.
18. **`mcp_api_keys`**: Workspace-scoped MCP secrets stored exclusively as peppered HMAC-SHA256 hashes (`key_hash`, `key_prefix`, `scopes`, `last_used_at`, `expires_at`, `revoked_at`).

## Migrations

Migrations are managed by Alembic in `backend/app/migrations/versions/`:
- `c6c0af94f36b_initial_schema.py`: Creates all tables, foreign keys, indexes, and unique constraints.
- `0002_supabase_rls_policies.py`: Enables Row Level Security (`ENABLE ROW LEVEL SECURITY`) and creates `public.firstpass_is_workspace_member(ws_id)` policies on PostgreSQL.
