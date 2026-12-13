import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.workspace import utc_now


class BuyerProfile(Base):
    __tablename__ = "buyer_profiles"
    __table_args__ = (
        Index("ix_buyer_profiles_workspace_id", "workspace_id"),
        Index("ix_buyer_profiles_ws_name", "workspace_id", "name"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    legal_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    gstin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    contact_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    contact_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    payment_terms_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    default_currency: Mapped[str] = mapped_column(String(10), nullable=False, default="INR")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    requirements: Mapped["BuyerRequirement | None"] = relationship(
        back_populates="buyer", uselist=False, cascade="all, delete-orphan"
    )
    document_requirements: Mapped[list["BuyerDocumentRequirement"]] = relationship(
        back_populates="buyer", cascade="all, delete-orphan"
    )


class BuyerRequirement(Base):
    __tablename__ = "buyer_requirements"
    __table_args__ = (
        UniqueConstraint("buyer_id", name="uq_buyer_requirements_buyer_id"),
        Index("ix_buyer_requirements_workspace_id", "workspace_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    buyer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("buyer_profiles.id", ondelete="CASCADE"), nullable=False
    )
    requires_po: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    requires_grn: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_delivery_proof: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_quality_certificate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_signed_invoice: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_gstin: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_valid_po_date: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    price_tolerance_percent: Mapped[Decimal] = mapped_column(
        Numeric(8, 4), nullable=False, default=Decimal("0.0000")
    )
    price_tolerance_absolute: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00")
    )
    quantity_tolerance_percent: Mapped[Decimal] = mapped_column(
        Numeric(8, 4), nullable=False, default=Decimal("0.0000")
    )
    invoice_date_window_days: Mapped[int] = mapped_column(Integer, nullable=False, default=90)
    accepted_currency: Mapped[str] = mapped_column(String(10), nullable=False, default="INR")
    submission_instructions: Mapped[str | None] = mapped_column(Text, nullable=True)
    additional_requirements_json: Mapped[dict | None] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    buyer: Mapped["BuyerProfile"] = relationship(back_populates="requirements")


class BuyerDocumentRequirement(Base):
    __tablename__ = "buyer_document_requirements"
    __table_args__ = (
        UniqueConstraint("buyer_id", "document_type", name="uq_buyer_doc_req_buyer_type"),
        Index("ix_buyer_document_requirements_workspace_id", "workspace_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    buyer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("buyer_profiles.id", ondelete="CASCADE"), nullable=False
    )
    document_type: Mapped[str] = mapped_column(String(60), nullable=False)
    is_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    buyer: Mapped["BuyerProfile"] = relationship(back_populates="document_requirements")


class BuyerRuleVersion(Base):
    __tablename__ = "buyer_rule_versions"
    __table_args__ = (
        Index("ix_buyer_rule_versions_workspace_id", "workspace_id"),
        Index("ix_buyer_rule_versions_buyer_id", "buyer_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    buyer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("buyer_profiles.id", ondelete="CASCADE"), nullable=False
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    previous_snapshot: Mapped[dict | None] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True
    )
    new_snapshot: Mapped[dict] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    changed_fields: Mapped[list[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    changed_by: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    changed_by_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
