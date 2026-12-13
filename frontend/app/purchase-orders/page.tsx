"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, ClipboardList, Plus, Search, Trash2 } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import {
  Button,
  Input,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
} from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/format";
import { BuyerProfile, InvoiceSummary, PurchaseOrder } from "@/types";
import "./procurement.css";

export default function PurchaseOrdersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [buyerFilter, setBuyerFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const initialForm = {
    buyer_id: "",
    po_number: "",
    po_date: new Date().toLocaleDateString("sv-SE"),
    valid_until: "",
    currency: "INR",
    payment_terms_days: "30",
    notes: "",
    lines: [
      {
        item_code: "",
        description: "",
        ordered_quantity: "100",
        unit_price: "500.00",
        tax_rate: "0",
      },
    ],
  };
  const [form, setForm] = useState(initialForm);

  const { data: buyers } = useQuery({
    queryKey: ["buyers-active"],
    queryFn: () => apiFetch<BuyerProfile[]>("/api/v1/buyers"),
  });

  const { data: pos, isLoading } = useQuery({
    queryKey: ["purchase-orders", search, buyerFilter, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (buyerFilter) params.set("buyer_id", buyerFilter);
      if (statusFilter) params.set("status", statusFilter);
      return apiFetch<PurchaseOrder[]>(`/api/v1/purchase-orders?${params.toString()}`);
    },
  });

  const { data: invoices } = useQuery({ queryKey: ["invoices"], queryFn: () => apiFetch<InvoiceSummary[]>("/api/v1/invoices") });

  const selectedBuyer = buyers?.find((b) => b.id === (form.buyer_id || buyers?.[0]?.id));
  const effectiveCurrency = form.buyer_id ? form.currency : (selectedBuyer?.default_currency || form.currency);

  const createMut = useMutation({
    mutationFn: () => {
      const targetBuyerId = form.buyer_id || buyers?.[0]?.id;
      if (!targetBuyerId) throw new Error("Create an active buyer before registering a purchase order.");
      return apiFetch<PurchaseOrder>("/api/v1/purchase-orders", {
        method: "POST",
        body: JSON.stringify({
          buyer_id: targetBuyerId,
          po_number: form.po_number,
          po_date: form.po_date,
          valid_until: form.valid_until || null,
          currency: effectiveCurrency,
          payment_terms_days: Number(form.payment_terms_days) || selectedBuyer?.payment_terms_days || 30,
          notes: form.notes || null,
          lines: form.lines,
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["purchase-orders"] });
      setModalOpen(false);
      setForm(initialForm);
      setErrMsg(null);
    },
    onError: (err) => setErrMsg(err instanceof Error ? err.message : "Failed to create PO"),
  });

  return (
    <AppShell>
      <PageHeader title="Purchase orders" subtitle="Review order utilization, validity, and linked invoices."
        actions={<button className="fp-action fp-action-primary" onClick={() => setModalOpen(true)}><Plus size={15} /> Register purchase order</button>} />
      <div className="procurement-filters">
        <label><Search size={15} /><Input aria-label="Search purchase orders" placeholder="Search PO number" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <Select aria-label="Filter purchase orders by buyer" value={buyerFilter} onChange={(event) => setBuyerFilter(event.target.value)}>
          <option value="">All buyers</option>{buyers?.map((buyer) => <option key={buyer.id} value={buyer.id}>{buyer.name}</option>)}
        </Select>
        <Select aria-label="Filter purchase order status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
          <option value="">All statuses</option><option value="ACTIVE">Active</option><option value="PARTIALLY_BILLED">Partially billed</option><option value="CLOSED">Closed</option><option value="CANCELLED">Cancelled</option>
        </Select>
      </div>
      <section className="procurement-ledger" aria-label="Purchase order register">
        <div className="procurement-labels"><span>Purchase order</span><span>Quantity utilization</span><span>Order total</span><span>Invoices</span><span>Valid until</span></div>
        {isLoading && <p className="procurement-empty" role="status">Loading purchase orders…</p>}
        {!isLoading && !pos?.length && <p className="procurement-empty">No purchase orders match these filters.</p>}
        {pos?.map((order) => {
          const ordered = order.lines.reduce((total, line) => total + Number(line.ordered_quantity), 0);
          const billed = order.lines.reduce((total, line) => total + Number(line.billed_quantity), 0);
          const remaining = order.lines.reduce((total, line) => total + Number(line.remaining_quantity), 0);
          return <article className="procurement-row" key={order.id}>
            <div className="procurement-order"><span className="procurement-icon"><ClipboardList size={16} /></span><span><Link href={`/purchase-orders/${order.id}`}>{order.po_number} <ArrowUpRight size={13} /></Link><small>{order.buyer_name}</small><StatusBadge status={order.status} /></span></div>
            <div className="procurement-utilization"><div><b>{billed.toLocaleString("en-IN")} / {ordered.toLocaleString("en-IN")}</b><small>{remaining.toLocaleString("en-IN")} remaining</small></div>
              <progress value={Math.min(ordered, billed)} max={ordered || 1} aria-label={`Quantity utilized for ${order.po_number}`} /></div>
            <div><span className="procurement-mobile-label">Order total</span><b>{formatCurrency(order.total_amount, order.currency)}</b></div>
            <div><span className="procurement-mobile-label">Invoices</span>{invoices ? invoices.filter((invoice) => invoice.purchase_order_id === order.id).length : "—"}</div>
            <div><span className="procurement-mobile-label">Valid until</span>{formatDate(order.valid_until)}</div>
          </article>;
        })}
      </section>
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Register Purchase Order"
        maxWidth="max-w-2xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMut.mutate();
          }}
          className="space-y-4"
        >
          {errMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errMsg}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Buyer *</label>
              <Select
                required
                value={form.buyer_id || buyers?.[0]?.id || ""}
                onChange={(e) => {
                  const chosen = buyers?.find((b) => b.id === e.target.value);
                  setForm({
                    ...form,
                    buyer_id: e.target.value,
                    currency: chosen?.default_currency || form.currency,
                    payment_terms_days: String(chosen?.payment_terms_days ?? form.payment_terms_days),
                  });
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
              <label className="mb-1 block text-xs font-medium">Currency</label>
              <Select
                value={effectiveCurrency}
                onChange={(e) => setForm({ ...form, buyer_id: form.buyer_id || buyers?.[0]?.id || "", currency: e.target.value })}
              >
                <option value="INR">INR</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">PO Number *</label>
              <Input
                required
                placeholder="e.g. PO-105"
                value={form.po_number}
                onChange={(e) => setForm({ ...form, po_number: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">PO Date *</label>
              <Input
                type="date"
                required
                value={form.po_date}
                onChange={(e) => setForm({ ...form, po_date: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Valid Until</label>
              <Input
                type="date"
                value={form.valid_until}
                onChange={(e) => setForm({ ...form, valid_until: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500">Line Items</span>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    lines: [
                      ...form.lines,
                      { item_code: "", description: "", ordered_quantity: "1", unit_price: "0.00", tax_rate: "0" },
                    ],
                  })
                }
                className="text-xs font-semibold text-[#315EF5] hover:underline"
              >
                + Add Line
              </button>
            </div>
            {form.lines.map((line, idx) => (
              <div key={idx} className="grid gap-2 rounded-lg border border-slate-200 p-2.5 dark:border-slate-800 sm:grid-cols-12">
                <div className="sm:col-span-2">
                  <Input
                    placeholder="SKU"
                    value={line.item_code}
                    onChange={(e) => {
                      const next = [...form.lines];
                      next[idx].item_code = e.target.value;
                      setForm({ ...form, lines: next });
                    }}
                  />
                </div>
                <div className="sm:col-span-4">
                  <Input
                    required
                    placeholder="Description"
                    value={line.description}
                    onChange={(e) => {
                      const next = [...form.lines];
                      next[idx].description = e.target.value;
                      setForm({ ...form, lines: next });
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    type="number"
                    min="0.0001"
                    step="any"
                    required
                    placeholder="Qty"
                    value={line.ordered_quantity}
                    onChange={(e) => {
                      const next = [...form.lines];
                      next[idx].ordered_quantity = e.target.value;
                      setForm({ ...form, lines: next });
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    placeholder="Unit Price"
                    value={line.unit_price}
                    onChange={(e) => {
                      const next = [...form.lines];
                      next[idx].unit_price = e.target.value;
                      setForm({ ...form, lines: next });
                    }}
                  />
                </div>
                <div className="sm:col-span-1">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Tax %"
                    value={line.tax_rate}
                    onChange={(e) => {
                      const next = [...form.lines];
                      next[idx].tax_rate = e.target.value;
                      setForm({ ...form, lines: next });
                    }}
                  />
                </div>
                <div className="flex items-center justify-end sm:col-span-1">
                  {form.lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, lines: form.lines.filter((_, i) => i !== idx) })}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMut.isPending}>
              Create Purchase Order
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
