"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CheckCircle2, Plus, Trash2, UploadCloud } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Button, Card, Input, PageHeader, Select, Textarea } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBytes, formatCurrency } from "@/lib/format";
import { BuyerProfile, InvoiceDetail, PurchaseOrder } from "@/types";

interface LineDraft {
  purchase_order_line_id: string;
  item_code: string;
  description: string;
  quantity: string;
  unit_price: string;
  discount_amount: string;
  tax_rate: string;
}

const STEPS = [
  "Invoice info",
  "Purchase order",
  "Line items",
  "Documents",
  "Review",
];

export default function NewInvoiceWizardPage() {
  const router = useRouter();
  const { user } = useAuth();
  const progress = useRef<{ key: string; invoice: InvoiceDetail | null; uploaded: Set<File> } | null>(null);
  const [createdId, setCreatedId] = useState("");
  const [step, setStep] = useState(0);
  const stepper = useRef<HTMLElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    const button = stepper.current?.querySelector('[aria-current="step"]');
    button?.scrollIntoView({
      block: window.matchMedia("(max-width: 650px)").matches ? "start" : "nearest",
      inline: "nearest",
    });
  }, [step]);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const { data: buyers } = useQuery({
    queryKey: ["buyers-new-inv"],
    queryFn: () => apiFetch<BuyerProfile[]>("/api/v1/buyers"),
  });

  const [buyerId, setBuyerId] = useState("");
  const activeBuyerId = buyerId || buyers?.[0]?.id || "";
  const selectedBuyer = buyers?.find((b) => b.id === activeBuyerId);

  const { data: pos } = useQuery({
    queryKey: ["pos-for-buyer", activeBuyerId],
    queryFn: () =>
      apiFetch<PurchaseOrder[]>(`/api/v1/purchase-orders?buyer_id=${activeBuyerId}`),
    enabled: Boolean(activeBuyerId),
  });

  const [poId, setPoId] = useState("");
  const selectedPo = pos?.find((p) => p.id === poId);

  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierGstin, setSupplierGstin] = useState("");
  const supplier = supplierName.trim() || user?.workspace_name || "";
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toLocaleDateString("sv-SE"));
  const [dueDate, setDueDate] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [shippingAmount, setShippingAmount] = useState("0.00");
  const [otherCharges, setOtherCharges] = useState("0.00");
  const [discountAmount, setDiscountAmount] = useState("0.00");
  const [notes, setNotes] = useState("");
  const [runValidationOnCreate, setRunValidationOnCreate] = useState(true);

  const [lines, setLines] = useState<LineDraft[]>([
    {
      purchase_order_line_id: "",
      item_code: "",
      description: "",
      quantity: "1",
      unit_price: "0.00",
      discount_amount: "0.00",
      tax_rate: "0",
    },
  ]);

  const [pendingFiles, setPendingFiles] = useState<{ document_type: string; file: File }[]>([]);
  const [uploadDocType, setUploadDocType] = useState("INVOICE_PDF");

  const totals = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    for (const l of lines) {
      const base = Number(l.quantity || 0) * Number(l.unit_price || 0) - Number(l.discount_amount || 0);
      subtotal += base;
      tax += (base * Number(l.tax_rate || 0)) / 100;
    }
    const grand =
      subtotal - Number(discountAmount || 0) + Number(shippingAmount || 0) + Number(otherCharges || 0) + tax;
    return { subtotal, tax, grand };
  }, [lines, discountAmount, shippingAmount, otherCharges]);

  const handleSelectPo = (selectedId: string) => {
    setPoId(selectedId);
    const matched = pos?.find((p) => p.id === selectedId);
    if (matched && matched.lines.length > 0) {
      setLines(
        matched.lines.map((l) => ({
          purchase_order_line_id: l.id,
          item_code: l.item_code || "",
          description: l.description,
          quantity: String(Number(l.remaining_quantity)),
          unit_price: String(l.unit_price),
          discount_amount: "0.00",
          tax_rate: String(l.tax_rate),
        }))
      );
      setCurrency(matched.currency);
    }
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const current = progress.current ?? { key: crypto.randomUUID(), invoice: null, uploaded: new Set<File>() };
      progress.current = current;
      const created = current.invoice ?? await apiFetch<InvoiceDetail>("/api/v1/invoices", {
        method: "POST",
        body: JSON.stringify({
          idempotency_key: current.key,
          buyer_id: activeBuyerId,
          purchase_order_id: poId || null,
          invoice_number: invoiceNumber,
          supplier_name: supplier,
          supplier_gstin: supplierGstin || null,
          invoice_date: invoiceDate,
          due_date: dueDate || null,
          currency,
          shipping_amount: shippingAmount || "0.00",
          other_charges: otherCharges || "0.00",
          discount_amount: discountAmount || "0.00",
          notes: notes || null,
          lines: lines.map((l) => ({
            purchase_order_line_id: l.purchase_order_line_id || null,
            item_code: l.item_code || null,
            description: l.description,
            quantity: l.quantity,
            unit_price: l.unit_price,
            discount_amount: l.discount_amount || "0.00",
            tax_rate: l.tax_rate || "0",
          })),
        }),
      });
      current.invoice = created;
      setCreatedId(created.id);
      for (const item of pendingFiles) {
        if (current.uploaded.has(item.file)) continue;
        const fd = new FormData();
        fd.append("document_type", item.document_type);
        fd.append("file", item.file);
        await apiFetch(`/api/v1/invoices/${created.id}/documents`, { method: "POST", body: fd });
        current.uploaded.add(item.file);
      }
      if (runValidationOnCreate) {
        await apiFetch(`/api/v1/invoices/${created.id}/validate`, { method: "POST" });
      }
      return created;
    },
    onSuccess: (created) => router.push(`/invoices/${created.id}`),
    onError: (err) => setError(err instanceof Error ? err.message : "Failed to create invoice"),
  });

  const nextStep = () => {
    setError(null);
    if (step === 0 && (!invoiceNumber.trim() || !activeBuyerId || !supplier)) {
      setError("Buyer, Invoice Number, and Supplier Name are required.");
      return;
    }
    if (step === 2 && lines.some((l) => !l.description.trim() || Number(l.quantity) <= 0)) {
      setError("Every line item requires a description and positive quantity.");
      return;
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  return (
    <AppShell>
      <div className="mb-4">
        <Link
          href="/invoices"
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Invoice Cases
        </Link>
      </div>

      <PageHeader
        title="New invoice"
        subtitle="Register invoice details, link the purchase order, and attach source evidence."
      />

      {/* Interactive Stepper */}
      <nav ref={stepper} className="mb-4 flex gap-2 overflow-x-auto pb-1" aria-label="Invoice creation steps">
        {STEPS.map((label, idx) => (
          <button
            key={label}
            type="button"
            disabled={Boolean(createdId) || idx > step}
            onClick={() => idx <= step && setStep(idx)}
            aria-current={idx === step ? "step" : undefined}
            className={`shrink-0 scroll-mt-20 rounded-lg border px-3 py-2.5 text-left text-sm font-semibold transition-all ${
              idx === step
                ? "border-[#315EF5] bg-blue-50 text-[#315EF5] dark:bg-blue-950/60 dark:text-blue-300"
                : idx < step
                  ? "border-teal-200 bg-teal-50/70 text-teal-800 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-300"
                  : "border-slate-200 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-900"
            }`}
          >
            {idx + 1}. {label}
          </button>
        ))}
      </nav>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
          {error}
          {createdId && <Link href={`/invoices/${createdId}`} className="ml-2 underline">Open saved invoice</Link>}
        </div>
      )}

      <Card className="p-4 sm:p-6">
        {step === 0 && (
          <div className="grid gap-4 sm:grid-cols-2 [&_label]:text-sm">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Corporate Buyer *
              </label>
              <Select
                value={activeBuyerId}
                onChange={(e) => {
                  setBuyerId(e.target.value);
                  setPoId("");
                }}
              >
                {buyers?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Invoice Number *
              </label>
              <Input
                placeholder="e.g. INV-109"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Supplier Name *
              </label>
              <Input value={supplierName}
                placeholder={user?.workspace_name || "Supplier name"} onChange={(e) => setSupplierName(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Supplier GSTIN (Optional)
              </label>
              <Input
                placeholder="29AABCN1234F1Z5"
                value={supplierGstin}
                onChange={(e) => setSupplierGstin(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Invoice Date *
              </label>
              <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Due Date (Optional — auto from buyer terms)
              </label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Currency
              </label>
              <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option value="INR">INR</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </Select>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Associate Purchase Order ({selectedBuyer?.name})
              </label>
              <Select value={poId} onChange={(e) => handleSelectPo(e.target.value)}>
                <option value="">No Purchase Order linked</option>
                {pos?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.po_number} • {formatCurrency(p.total_amount, p.currency)} ({p.status})
                  </option>
                ))}
              </Select>
            </div>
            {selectedPo && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950">
                <p className="font-semibold text-slate-900 dark:text-white">
                  {selectedPo.po_number} — Line Items &amp; Remaining Quantities
                </p>
                <div className="mt-2 space-y-1.5">
                  {selectedPo.lines.map((l) => (
                    <div key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        <strong>{l.item_code || "-"}</strong> {l.description}
                      </span>
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        Remaining: <strong>{Number(l.remaining_quantity)}</strong> /{" "}
                        {Number(l.ordered_quantity)} @ {formatCurrency(l.unit_price, selectedPo.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Invoice Line Items
              </h3>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setLines([
                    ...lines,
                    {
                      purchase_order_line_id: "",
                      item_code: "",
                      description: "",
                      quantity: "1",
                      unit_price: "0.00",
                      discount_amount: "0.00",
                      tax_rate: "0",
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Line
              </Button>
            </div>
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800 sm:grid-cols-12"
              >
                <div className="sm:col-span-2">
                  <Input
                    placeholder="SKU"
                    value={line.item_code}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx].item_code = e.target.value;
                      setLines(next);
                    }}
                  />
                </div>
                <div className="sm:col-span-4">
                  <Input
                    placeholder="Description"
                    value={line.description}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx].description = e.target.value;
                      setLines(next);
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    placeholder="Qty"
                    value={line.quantity}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx].quantity = e.target.value;
                      setLines(next);
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    placeholder="Unit Price"
                    value={line.unit_price}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx].unit_price = e.target.value;
                      setLines(next);
                    }}
                  />
                </div>
                <div className="sm:col-span-1">
                  <Input
                    placeholder="Tax %"
                    value={line.tax_rate}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx].tax_rate = e.target.value;
                      setLines(next);
                    }}
                  />
                </div>
                <div className="flex items-center justify-end sm:col-span-1">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <div className="grid gap-3 border-t border-slate-200 pt-4 dark:border-slate-800 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs text-slate-500">Shipping</label>
                <Input value={shippingAmount} onChange={(e) => setShippingAmount(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-500">Other Charges</label>
                <Input value={otherCharges} onChange={(e) => setOtherCharges(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-500">Invoice Discount</label>
                <Input value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} />
              </div>
              <div className="rounded-xl bg-slate-50 p-3 text-right dark:bg-slate-950">
                <p className="text-xs text-slate-500">
                  Subtotal: {formatCurrency(totals.subtotal, currency)}
                </p>
                <p className="text-base font-bold text-slate-900 dark:text-white">
                  Total: {formatCurrency(totals.grand, currency)}
                </p>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                className="w-full sm:w-56"
                value={uploadDocType}
                onChange={(e) => setUploadDocType(e.target.value)}
              >
                <option value="INVOICE_PDF">Invoice PDF</option>
                <option value="DELIVERY_PROOF">Delivery Proof</option>
                <option value="PURCHASE_ORDER">Purchase Order</option>
                <option value="GOODS_RECEIPT">Goods Receipt Note</option>
                <option value="QUALITY_CERTIFICATE">Quality Certificate</option>
                <option value="SIGNED_INVOICE">Signed Invoice</option>
                <option value="OTHER">Other</option>
              </Select>
            </div>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const dropped = Array.from(e.dataTransfer.files || []);
                if (dropped.length) {
                  setPendingFiles((prev) => [
                    ...prev,
                    ...dropped.map((file) => ({ document_type: uploadDocType, file })),
                  ]);
                }
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition-colors ${
                dragOver
                  ? "border-[#315EF5] bg-blue-50/50 dark:bg-blue-950/30"
                  : "border-slate-300 hover:border-slate-400 dark:border-slate-700"
              }`}
            >
              <UploadCloud className="h-8 w-8 text-[#315EF5]" />
              <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-white">
                Drag and drop PDF, JPEG, or PNG files here
              </p>
              <p className="mt-1 text-xs text-slate-500">or click to browse from your computer</p>
              <input
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  setPendingFiles((prev) => [
                    ...prev,
                    ...files.map((file) => ({ document_type: uploadDocType, file })),
                  ]);
                  e.target.value = "";
                }}
              />
            </label>
            {pendingFiles.length > 0 && (
              <div className="space-y-2">
                {pendingFiles.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <strong>{item.file.name}</strong> ({item.document_type} •{" "}
                      {formatBytes(item.file.size)})
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingFiles(pendingFiles.filter((_, i) => i !== idx))}
                      className="text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950 sm:grid-cols-3">
              <div>
                <p className="text-slate-500">Invoice Number</p>
                <p className="font-bold text-slate-900 dark:text-white">{invoiceNumber}</p>
              </div>
              <div>
                <p className="text-slate-500">Buyer</p>
                <p className="font-bold text-slate-900 dark:text-white">{selectedBuyer?.name}</p>
              </div>
              <div>
                <p className="text-slate-500">Grand Total</p>
                <p className="font-bold text-slate-900 dark:text-white">
                  {formatCurrency(totals.grand, currency)}
                </p>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Notes
              </label>
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={runValidationOnCreate}
                onChange={(e) => setRunValidationOnCreate(e.target.checked)}
              />
              Run deterministic 11-check validation immediately after creating
            </label>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Button
            type="button"
            variant="outline"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0}
          >
            Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button type="button" onClick={nextStep}>
              Continue <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending}
            >
              <CheckCircle2 className="h-4 w-4" />
              {createMutation.isPending ? "Creating Case..." : "Create Invoice Case"}
            </Button>
          )}
        </div>
      </Card>
    </AppShell>
  );
}
