export interface UserProfile {
  user_id: string;
  email: string;
  full_name: string;
  workspace_id: string;
  workspace_name: string;
  role: string;
  auth_mode: string;
}

export interface Workspace {
  id: string;
  name: string;
  legal_name: string | null;
  gstin: string | null;
  country: string;
  default_currency: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceMember {
  id: string;
  user_id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  created_at: string;
}

export interface BuyerDocumentRequirement {
  id: string;
  document_type: string;
  is_required: boolean;
  description: string | null;
}

export interface BuyerRequirements {
  id: string;
  buyer_id: string;
  requires_po: boolean;
  requires_grn: boolean;
  requires_delivery_proof: boolean;
  requires_quality_certificate: boolean;
  requires_signed_invoice: boolean;
  requires_gstin: boolean;
  requires_valid_po_date: boolean;
  price_tolerance_percent: string;
  price_tolerance_absolute: string;
  quantity_tolerance_percent: string;
  invoice_date_window_days: number;
  accepted_currency: string;
  submission_instructions: string | null;
  additional_requirements_json: Record<string, unknown> | null;
  document_requirements: BuyerDocumentRequirement[];
}

export interface BuyerProfile {
  id: string;
  workspace_id: string;
  name: string;
  legal_name: string | null;
  gstin: string | null;
  address: string | null;
  contact_name: string | null;
  contact_email: string | null;
  payment_terms_days: number;
  default_currency: string;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  requirements: BuyerRequirements | null;
}

export interface PurchaseOrderLine {
  id: string;
  purchase_order_id: string;
  item_code: string | null;
  description: string;
  ordered_quantity: string;
  unit_price: string;
  tax_rate: string;
  discount_amount: string;
  line_total: string;
  billed_quantity: string;
  remaining_quantity: string;
  accepted_grn_quantity: string | null;
}

export interface GoodsReceiptLine {
  id: string;
  purchase_order_line_id: string;
  received_quantity: string;
  accepted_quantity: string;
  rejected_quantity: string;
}

export interface GoodsReceipt {
  id: string;
  purchase_order_id: string;
  grn_number: string;
  received_date: string;
  status: string;
  notes: string | null;
  created_at: string;
  lines: GoodsReceiptLine[];
}

export interface PurchaseOrder {
  id: string;
  workspace_id: string;
  buyer_id: string;
  buyer_name: string | null;
  po_number: string;
  po_date: string;
  valid_until: string | null;
  currency: string;
  payment_terms_days: number;
  status: string;
  notes: string | null;
  total_amount: string;
  created_at: string;
  updated_at: string;
  lines: PurchaseOrderLine[];
  goods_receipts: GoodsReceipt[];
}

export interface InvoiceLine {
  id: string;
  invoice_id: string;
  purchase_order_line_id: string | null;
  item_code: string | null;
  description: string;
  quantity: string;
  unit_price: string;
  discount_amount: string;
  tax_rate: string;
  tax_amount: string;
  line_total: string;
}

export interface DocumentItem {
  id: string;
  workspace_id: string;
  invoice_id: string;
  buyer_id: string;
  document_type: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  sha256_hash: string;
  uploaded_by: string | null;
  created_at: string;
  invoice_number?: string | null;
  buyer_name?: string | null;
}

export interface InvoiceSummary {
  id: string;
  workspace_id: string;
  buyer_id: string;
  buyer_name: string | null;
  purchase_order_id: string | null;
  po_number: string | null;
  po_reference_text: string | null;
  invoice_number: string;
  supplier_name: string;
  invoice_date: string;
  due_date: string | null;
  currency: string;
  total_amount: string;
  status: string;
  submission_status: string;
  latest_validation_status: string | null;
  open_error_count: number;
  open_warning_count: number;
  main_open_issue: string | null;
  is_overdue: boolean;
  updated_at: string;
}

export interface InvoiceDetail {
  id: string;
  workspace_id: string;
  buyer_id: string;
  buyer_name: string | null;
  purchase_order_id: string | null;
  po_number: string | null;
  po_reference_text: string | null;
  invoice_number: string;
  supplier_name: string;
  supplier_gstin: string | null;
  invoice_date: string;
  due_date: string | null;
  currency: string;
  subtotal: string;
  discount_amount: string;
  shipping_amount: string;
  other_charges: string;
  tax_amount: string;
  total_amount: string;
  status: string;
  submission_status: string;
  notes: string | null;
  source_document_names: string[] | null;
  is_overdue: boolean;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  acknowledged_at: string | null;
  paid_at: string | null;
  lines: InvoiceLine[];
  documents: DocumentItem[];
}

export interface FindingResolution {
  id: string;
  finding_id: string;
  resolution_type: string;
  resolution_reason: string;
  resolved_by: string | null;
  created_at: string;
}

export interface ValidationFinding {
  id: string;
  validation_run_id: string;
  invoice_id: string;
  finding_code: string;
  category: string;
  severity: "ERROR" | "WARNING" | "INFO";
  title: string;
  description: string;
  field_name: string | null;
  expected_value: string | null;
  actual_value: string | null;
  status: "OPEN" | "RESOLVED" | "WAIVED" | "DISMISSED";
  created_at: string;
  updated_at: string;
  resolutions: FindingResolution[];
}

export interface ValidationRun {
  id: string;
  invoice_id: string;
  run_number: number;
  overall_status: string;
  total_checks: number;
  passed_checks: number;
  failed_checks: number;
  warning_checks: number;
  check_results: Record<string, string> | null;
  started_at: string;
  completed_at: string;
  created_by: string | null;
  findings: ValidationFinding[];
}

export interface SubmissionChecklist {
  invoice_id: string;
  invoice_number: string;
  readiness_status: string;
  required_documents: {
    document_type: string;
    required: boolean;
    uploaded: boolean;
    matching_files: string[];
  }[];
  completed_documents: string[];
  missing_documents: string[];
  claude_supplied_source_document_names: string[];
  outstanding_blockers: ValidationFinding[];
  remaining_warnings: ValidationFinding[];
  is_ready_for_submission: boolean;
}

export interface ActivityEvent {
  id: string;
  workspace_id: string;
  entity_type: string;
  entity_id: string;
  actor_user_id: string | null;
  actor_label: string | null;
  action: string;
  description: string;
  metadata_json: Record<string, unknown> | null;
  created_at: string;
}

export interface McpApiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface McpApiKeyCreated extends McpApiKey {
  raw_key: string;
}

export interface McpInfo {
  status: string;
  transport: string;
  protocol_sdk: string;
  endpoint_url: string;
  auth_header: string;
  workspace_id: string;
  tools: { name: string; scope: string; description: string; input_schema: Record<string, unknown>; output_schema: Record<string, unknown> | null }[];
}

export interface DashboardSummary {
  currency: string;
  currencies: string[];
  total_invoices: number;
  blocked_invoices: number;
  needs_review_invoices: number;
  ready_for_submission_invoices: number;
  submitted_invoices: number;
  paid_invoices: number;
  outstanding_value: string;
  attention_required_count: number;
  status_distribution: { status: string; count: number }[];
  value_by_status: { status: string; value: number }[];
  monthly_trend: { month: string; count: number; value: number; paid: number; outstanding: number; blocked: number; ready: number }[];
  attention_queue: {
    id: string;
    invoice_number: string;
    buyer_name: string;
    po_number: string | null;
    currency: string;
    total_amount: string;
    status: string;
    due_date: string | null;
    updated_at: string;
  }[];
}
