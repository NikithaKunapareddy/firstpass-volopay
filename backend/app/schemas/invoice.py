import uuid
from datetime import date, datetime
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field


class InvoiceLineInput(BaseModel):
    purchase_order_line_id: uuid.UUID | None = None
    item_code: str | None = Field(default=None, max_length=100)
    description: str = Field(min_length=1, max_length=500)
    quantity: Decimal
    unit_price: Decimal
    discount_amount: Decimal = Decimal("0.00")
    tax_rate: Decimal = Decimal("0.00")
    tax_amount: Decimal | None = None
    line_total: Decimal | None = None


class InvoiceLineResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    invoice_id: uuid.UUID
    purchase_order_line_id: uuid.UUID | None
    item_code: str | None
    description: str
    quantity: Decimal
    unit_price: Decimal
    discount_amount: Decimal
    tax_rate: Decimal
    tax_amount: Decimal
    line_total: Decimal


class DocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    invoice_id: uuid.UUID
    buyer_id: uuid.UUID
    document_type: str
    file_name: str
    mime_type: str
    file_size: int
    sha256_hash: str
    uploaded_by: uuid.UUID | None
    created_at: datetime
    invoice_number: str | None = None
    buyer_name: str | None = None


class InvoiceCreate(BaseModel):
    buyer_id: uuid.UUID
    purchase_order_id: uuid.UUID | None = None
    po_reference_text: str | None = Field(default=None, max_length=100)
    invoice_number: str = Field(min_length=1, max_length=100)
    supplier_name: str = Field(min_length=1, max_length=200)
    supplier_gstin: str | None = Field(default=None, max_length=20)
    invoice_date: date
    due_date: date | None = None
    currency: str = Field(default="INR", min_length=3, max_length=10)
    subtotal: Decimal | None = None
    discount_amount: Decimal = Decimal("0.00")
    shipping_amount: Decimal = Decimal("0.00")
    other_charges: Decimal = Decimal("0.00")
    tax_amount: Decimal | None = None
    total_amount: Decimal | None = None
    notes: str | None = None
    source_document_names: list[str] | None = None
    idempotency_key: str | None = Field(default=None, max_length=128)
    lines: list[InvoiceLineInput] = Field(min_length=1)


class InvoiceUpdate(BaseModel):
    purchase_order_id: uuid.UUID | None = None
    po_reference_text: str | None = Field(default=None, max_length=100)
    invoice_number: str | None = Field(default=None, min_length=1, max_length=100)
    supplier_name: str | None = Field(default=None, min_length=1, max_length=200)
    supplier_gstin: str | None = Field(default=None, max_length=20)
    invoice_date: date | None = None
    due_date: date | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    subtotal: Decimal | None = None
    discount_amount: Decimal | None = None
    shipping_amount: Decimal | None = None
    other_charges: Decimal | None = None
    tax_amount: Decimal | None = None
    total_amount: Decimal | None = None
    notes: str | None = None
    source_document_names: list[str] | None = None
    lines: list[InvoiceLineInput] | None = None


class InvoiceSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    buyer_id: uuid.UUID
    buyer_name: str | None = None
    purchase_order_id: uuid.UUID | None
    po_number: str | None = None
    po_reference_text: str | None
    invoice_number: str
    supplier_name: str
    invoice_date: date
    due_date: date | None
    currency: str
    total_amount: Decimal
    status: str
    submission_status: str
    latest_validation_status: str | None = None
    open_error_count: int = 0
    open_warning_count: int = 0
    main_open_issue: str | None = None
    is_overdue: bool = False
    updated_at: datetime


class InvoiceDetailResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    buyer_id: uuid.UUID
    buyer_name: str | None = None
    purchase_order_id: uuid.UUID | None
    po_number: str | None = None
    po_reference_text: str | None
    invoice_number: str
    supplier_name: str
    supplier_gstin: str | None
    invoice_date: date
    due_date: date | None
    currency: str
    subtotal: Decimal
    discount_amount: Decimal
    shipping_amount: Decimal
    other_charges: Decimal
    tax_amount: Decimal
    total_amount: Decimal
    status: str
    submission_status: str
    notes: str | None
    source_document_names: list[str] | None
    is_overdue: bool = False
    created_at: datetime
    updated_at: datetime
    submitted_at: datetime | None
    acknowledged_at: datetime | None
    paid_at: datetime | None
    lines: list[InvoiceLineResponse] = Field(default_factory=list)
    documents: list[DocumentResponse] = Field(default_factory=list)


class StatusActionRequest(BaseModel):
    note: str | None = None
