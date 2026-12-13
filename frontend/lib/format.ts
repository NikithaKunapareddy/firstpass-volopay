export function formatCurrency(amount: string | number | null | undefined, currency = "INR"): string {
  const num = typeof amount === "number" ? amount : Number(amount || 0);
  if (Number.isNaN(num)) return `${currency} 0.00`;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency} ${num.toFixed(2)}`;
  }
}

export function parseTimestamp(value: string): Date {
  const hasNoOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value);
  return new Date(hasNoOffset ? value + "Z" : value);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleDateString("en-IN", {
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : undefined,
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const dt = parseTimestamp(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleString("en-IN", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function statusBadgeStyle(status: string): string {
  switch (status?.toUpperCase()) {
    case "READY_FOR_SUBMISSION":
    case "READY":
    case "ACTIVE":
    case "RESOLVED":
    case "PAID":
    case "PASSED":
      return "bg-teal-50 text-teal-800 border-teal-200";
    case "SUBMITTED":
    case "ACKNOWLEDGED":
    case "PARTIALLY_BILLED":
    case "RECEIVED":
      return "bg-blue-50 text-blue-800 border-blue-200";
    case "NEEDS_REVIEW":
    case "WARNING":
    case "WAIVED":
    case "DRAFT":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "BLOCKED":
    case "DISPUTED":
    case "ERROR":
    case "CANCELLED":
    case "FAILED":
      return "bg-red-50 text-red-800 border-red-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export function formatStatusLabel(status: string | null | undefined): string {
  if (!status) return "Not Run";
  return status.replace(/_/g, " ");
}
