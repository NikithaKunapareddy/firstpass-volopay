import enum


class WorkspaceRole(str, enum.Enum):
    OWNER = "OWNER"
    ADMIN = "ADMIN"
    FINANCE_OPERATOR = "FINANCE_OPERATOR"
    REVIEWER = "REVIEWER"
    VIEWER = "VIEWER"


class POStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    PARTIALLY_BILLED = "PARTIALLY_BILLED"
    CLOSED = "CLOSED"
    CANCELLED = "CANCELLED"


class GRNStatus(str, enum.Enum):
    RECEIVED = "RECEIVED"
    PARTIAL = "PARTIAL"
    REJECTED = "REJECTED"


class InvoiceStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    BLOCKED = "BLOCKED"
    NEEDS_REVIEW = "NEEDS_REVIEW"
    READY_FOR_SUBMISSION = "READY_FOR_SUBMISSION"
    SUBMITTED = "SUBMITTED"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    DISPUTED = "DISPUTED"
    PAID = "PAID"


class SubmissionStatus(str, enum.Enum):
    NOT_SUBMITTED = "NOT_SUBMITTED"
    READY = "READY"
    SUBMITTED = "SUBMITTED"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    DISPUTED = "DISPUTED"
    PAID = "PAID"


class ValidationResultStatus(str, enum.Enum):
    BLOCKED = "BLOCKED"
    NEEDS_REVIEW = "NEEDS_REVIEW"
    READY_FOR_SUBMISSION = "READY_FOR_SUBMISSION"


class FindingSeverity(str, enum.Enum):
    ERROR = "ERROR"
    WARNING = "WARNING"
    INFO = "INFO"


class FindingStatus(str, enum.Enum):
    OPEN = "OPEN"
    RESOLVED = "RESOLVED"
    WAIVED = "WAIVED"
    DISMISSED = "DISMISSED"


class ResolutionType(str, enum.Enum):
    FIXED = "FIXED"
    WAIVED = "WAIVED"
    DISMISSED = "DISMISSED"


class DocumentType(str, enum.Enum):
    INVOICE_PDF = "INVOICE_PDF"
    PURCHASE_ORDER = "PURCHASE_ORDER"
    GOODS_RECEIPT = "GOODS_RECEIPT"
    DELIVERY_PROOF = "DELIVERY_PROOF"
    QUALITY_CERTIFICATE = "QUALITY_CERTIFICATE"
    SIGNED_INVOICE = "SIGNED_INVOICE"
    OTHER = "OTHER"
