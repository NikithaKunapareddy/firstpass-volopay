import uuid
from datetime import date, datetime
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field


class PurchaseOrderLineInput(BaseModel):
    item_code: str | None = Field(default=None, max_length=100)
    description: str = Field(min_length=1, max_length=500)
    ordered_quantity: Decimal = Field(gt=Decimal("0"))
    unit_price: Decimal = Field(ge=Decimal("0"))
    tax_rate: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    discount_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))


class PurchaseOrderLineResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    purchase_order_id: uuid.UUID
    item_code: str | None
    description: str
    ordered_quantity: Decimal
    unit_price: Decimal
    tax_rate: Decimal
    discount_amount: Decimal
    line_total: Decimal = Decimal("0.00")
    billed_quantity: Decimal = Decimal("0.0000")
    remaining_quantity: Decimal = Decimal("0.0000")
    accepted_grn_quantity: Decimal | None = None


class PurchaseOrderCreate(BaseModel):
    buyer_id: uuid.UUID
    po_number: str = Field(min_length=1, max_length=100)
    po_date: date
    valid_until: date | None = None
    currency: str = Field(default="INR", min_length=3, max_length=10)
    payment_terms_days: int = Field(default=30, ge=0, le=365)
    status: str = Field(default="ACTIVE")
    notes: str | None = None
    lines: list[PurchaseOrderLineInput] = Field(min_length=1)


class PurchaseOrderUpdate(BaseModel):
    po_number: str | None = Field(default=None, min_length=1, max_length=100)
    po_date: date | None = None
    valid_until: date | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    payment_terms_days: int | None = Field(default=None, ge=0, le=365)
    status: str | None = None
    notes: str | None = None
    lines: list[PurchaseOrderLineInput] | None = None


class GoodsReceiptLineInput(BaseModel):
    purchase_order_line_id: uuid.UUID
    received_quantity: Decimal = Field(ge=Decimal("0"))
    accepted_quantity: Decimal = Field(ge=Decimal("0"))
    rejected_quantity: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))


class GoodsReceiptCreate(BaseModel):
    grn_number: str = Field(min_length=1, max_length=100)
    received_date: date
    status: str = Field(default="RECEIVED")
    notes: str | None = None
    lines: list[GoodsReceiptLineInput] = Field(min_length=1)


class GoodsReceiptLineResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    purchase_order_line_id: uuid.UUID
    received_quantity: Decimal
    accepted_quantity: Decimal
    rejected_quantity: Decimal


class GoodsReceiptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    purchase_order_id: uuid.UUID
    grn_number: str
    received_date: date
    status: str
    notes: str | None
    created_at: datetime
    lines: list[GoodsReceiptLineResponse] = Field(default_factory=list)


class PurchaseOrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    buyer_id: uuid.UUID
    buyer_name: str | None = None
    po_number: str
    po_date: date
    valid_until: date | None
    currency: str
    payment_terms_days: int
    status: str
    notes: str | None
    total_amount: Decimal = Decimal("0.00")
    created_at: datetime
    updated_at: datetime
    lines: list[PurchaseOrderLineResponse] = Field(default_factory=list)
    goods_receipts: list[GoodsReceiptResponse] = Field(default_factory=list)
