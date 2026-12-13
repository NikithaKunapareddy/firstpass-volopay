import type { InvoiceDetail } from "@/types";
import { formatCurrency, formatDate } from "@/lib/format";

export interface PdfText {
  page: number;
  index: number;
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  angle: number;
  range?: [number, number];
}

export interface ReviewField {
  key: string;
  label: string;
  value: string;
  variants: string[];
  captions?: RegExp;
  line?: string;
  editable?: boolean;
}

function normalized(text: string) {
  return text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

function numeric(text: string) {
  const cleaned = normalized(text).replace(/^(?:inr|usd|eur|gbp|₹|\$|€|£)\s*/, "").replaceAll(",", "");
  return /^-?\d+(?:\.\d+)?$/.test(cleaned) ? Number(cleaned) : null;
}

function sameRow(a: PdfText, b: PdfText) {
  return a.page === b.page && Math.abs(a.top - b.top) < Math.max(a.height, b.height) * 0.65;
}

export function locateField(field: ReviewField, text: PdfText[]): PdfText | undefined {
  if (!field.variants.length) return;
  const candidates = text.filter((run) => {
    const current = normalized(run.text);
    if (!current) return false;
    const caption = field.captions?.exec(current);
    const value = caption?.index === 0 ? current.slice(caption[0].length).replace(/^\s*[:#–-]\s*/, "").trim() : current;
    const matches = field.variants.some((variant) =>
      normalized(variant) === value || (numeric(value) !== null && numeric(variant) === numeric(value))
    );
    if (!matches) return false;
    if (field.line) {
      return current === normalized(field.line) || text.some((other) =>
        other !== run && sameRow(run, other) && normalized(other.text) === normalized(field.line!)
      );
    }
    if (!field.captions || caption?.index === 0) return true;
    return text.some((other) => other !== run && sameRow(run, other) && other.left < run.left &&
      field.captions!.test(normalized(other.text).replace(/[:#]$/, ""))
    );
  });
  // Some PDFs store an entire summary line as one text run. Only accept a
  // labeled value, then use its original character offsets in the PDF text layer.
  if (field.captions && !field.line) {
    for (const run of text) {
      if (!run.text.includes("|")) continue;
      for (const part of run.text.matchAll(/[^|]+/g)) {
        const labeled = /^\s*([^:]+):\s*(.+?)\s*$/.exec(part[0]);
        if (!labeled || !field.captions.test(normalized(labeled[1]))) continue;
        const value = labeled[2].split(/\s+\(/)[0].trimEnd();
        if (!field.variants.some((variant) => normalized(variant) === normalized(value) ||
          (numeric(value) !== null && numeric(variant) === numeric(value)))) continue;
        const start = part.index + part[0].indexOf(labeled[2]);
        candidates.push({ ...run, range: [start, start + value.length] });
      }
    }
  }
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function invoiceReviewFields(invoice: InvoiceDetail): ReviewField[] {
  const entry = (key: string, label: string, raw: string | null, options: Partial<ReviewField> = {}): ReviewField =>
    ({ key, label, value: raw || "—", variants: raw ? [raw] : [], ...options });
  const date = (key: string, label: string, raw: string | null, captions: RegExp) =>
    entry(key, label, raw, { value: formatDate(raw), variants: raw ? [raw, formatDate(raw)] : [], captions, editable: true });
  const money = (key: string, label: string, raw: string, captions: RegExp) =>
    entry(key, label, raw, { value: formatCurrency(raw, invoice.currency), captions, editable: true });
  return [
    entry("invoice_number", "Invoice number", invoice.invoice_number, { captions: /^(?:invoice (?:number|no\.?|#))\b/, editable: true }),
    date("invoice_date", "Invoice date", invoice.invoice_date, /^invoice date\b/),
    date("due_date", "Due date", invoice.due_date, /^(?:due date|payment due)\b/),
    entry("supplier_name", "Supplier", invoice.supplier_name, { captions: /^(?:supplier|seller|from)\b/, editable: true }),
    entry("supplier_gstin", "GSTIN", invoice.supplier_gstin, { captions: /^(?:supplier gstin|gstin)\b/, editable: true }),
    entry("buyer_name", "Buyer", invoice.buyer_name, { captions: /^(?:buyer|bill to|customer)\b/ }),
    entry("po_reference", "PO reference", invoice.po_reference_text || invoice.po_number, { captions: /^(?:po (?:reference|number|no\.?|#)|purchase order)\b/, editable: true }),
    ...invoice.lines.flatMap((line, index) => [
      entry(`${line.id}.description`, `Line ${index + 1} · Description`, line.description, { line: line.description, editable: true }),
      entry(`${line.id}.quantity`, `Line ${index + 1} · Quantity`, line.quantity, { value: String(Number(line.quantity)), line: line.description, editable: true }),
      entry(`${line.id}.unit_price`, `Line ${index + 1} · Unit price`, line.unit_price, { value: formatCurrency(line.unit_price, invoice.currency), line: line.description, editable: true }),
    ]),
    money("subtotal", "Subtotal", invoice.subtotal, /^(?:sub\s*total|net amount)\b/),
    money("tax_amount", "Tax", invoice.tax_amount, /^(?:tax total|total tax|tax amount|tax|gst amount|gst)\b/),
    money("total_amount", "Total payable", invoice.total_amount, /^(?:total payable|amount due|grand total|invoice total|total)\b/),
  ];
}
