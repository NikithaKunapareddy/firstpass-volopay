import uuid
from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field


class BuyerDocumentRequirementInput(BaseModel):
    document_type: str = Field(min_length=1, max_length=60)
    is_required: bool = True
    description: str | None = None


class BuyerDocumentRequirementResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_type: str
    is_required: bool
    description: str | None


class BuyerRequirementsUpdate(BaseModel):
    requires_po: bool = True
    requires_grn: bool = False
    requires_delivery_proof: bool = False
    requires_quality_certificate: bool = False
    requires_signed_invoice: bool = False
    requires_gstin: bool = False
    requires_valid_po_date: bool = True
    price_tolerance_percent: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    price_tolerance_absolute: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    quantity_tolerance_percent: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    invoice_date_window_days: int = Field(default=90, ge=0, le=3650)
    accepted_currency: str = Field(default="INR", min_length=3, max_length=10)
    submission_instructions: str | None = None
    additional_requirements_json: dict | None = None
    document_requirements: list[BuyerDocumentRequirementInput] | None = None


class BuyerRequirementsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    buyer_id: uuid.UUID
    requires_po: bool
    requires_grn: bool
    requires_delivery_proof: bool
    requires_quality_certificate: bool
    requires_signed_invoice: bool
    requires_gstin: bool
    requires_valid_po_date: bool
    price_tolerance_percent: Decimal
    price_tolerance_absolute: Decimal
    quantity_tolerance_percent: Decimal
    invoice_date_window_days: int
    accepted_currency: str
    submission_instructions: str | None
    additional_requirements_json: dict | None
    document_requirements: list[BuyerDocumentRequirementResponse] = Field(default_factory=list)


class BuyerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    legal_name: str | None = Field(default=None, max_length=255)
    gstin: str | None = Field(default=None, max_length=20)
    address: str | None = None
    contact_name: str | None = Field(default=None, max_length=200)
    contact_email: str | None = Field(default=None, max_length=255)
    payment_terms_days: int = Field(default=30, ge=0, le=365)
    default_currency: str = Field(default="INR", min_length=3, max_length=10)
    notes: str | None = None
    is_active: bool = True
    requirements: BuyerRequirementsUpdate | None = None


class BuyerUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    legal_name: str | None = Field(default=None, max_length=255)
    gstin: str | None = Field(default=None, max_length=20)
    address: str | None = None
    contact_name: str | None = Field(default=None, max_length=200)
    contact_email: str | None = Field(default=None, max_length=255)
    payment_terms_days: int | None = Field(default=None, ge=0, le=365)
    default_currency: str | None = Field(default=None, min_length=3, max_length=10)
    notes: str | None = None
    is_active: bool | None = None


class BuyerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    name: str
    legal_name: str | None
    gstin: str | None
    address: str | None
    contact_name: str | None
    contact_email: str | None
    payment_terms_days: int
    default_currency: str
    notes: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime
    requirements: BuyerRequirementsResponse | None = None
