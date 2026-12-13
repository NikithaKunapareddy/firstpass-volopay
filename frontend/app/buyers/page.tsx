"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowUpRight, Building2, CheckCircle2, Plus, Search } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import {
  Button,
  Input,
  Modal,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { BuyerProfile, InvoiceSummary } from "@/types";
import { formatCurrency } from "@/lib/format";
import "./relationships.css";

export default function BuyersDirectoryPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const initialBuyerForm = {
    name: "",
    legal_name: "",
    gstin: "",
    address: "",
    contact_name: "",
    contact_email: "",
    payment_terms_days: "30",
    default_currency: "INR",
    notes: "",
    requires_po: true,
    requires_grn: false,
    requires_delivery_proof: false,
    requires_quality_certificate: false,
    requires_signed_invoice: false,
    requires_gstin: false,
    price_tolerance_percent: "1.00",
    quantity_tolerance_percent: "0.00",
  };
  const [form, setForm] = useState(initialBuyerForm);

  const { data: buyers = [], isLoading } = useQuery({
    queryKey: ["buyers", search, showInactive],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (showInactive) params.set("include_inactive", "true");
      return apiFetch<BuyerProfile[]>(`/api/v1/buyers?${params.toString()}`);
    },
  });

  const selected = buyers.find((buyer) => buyer.id === selectedId) || buyers[0];
  const { data: invoices } = useQuery({
    queryKey: ["buyer-invoices", selected?.id],
    queryFn: () => apiFetch<InvoiceSummary[]>(`/api/v1/invoices?buyer_id=${selected.id}`),
    enabled: Boolean(selected),
  });
  const outstanding = new Map<string, number>();
  for (const invoice of invoices || []) {
    if (invoice.status !== "PAID") outstanding.set(invoice.currency, (outstanding.get(invoice.currency) || 0) + Number(invoice.total_amount));
  }

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<BuyerProfile>("/api/v1/buyers", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          legal_name: form.legal_name || null,
          gstin: form.gstin || null,
          address: form.address || null,
          contact_name: form.contact_name || null,
          contact_email: form.contact_email || null,
          payment_terms_days: Number(form.payment_terms_days) || 30,
          default_currency: form.default_currency || "INR",
          notes: form.notes || null,
          requirements: {
            requires_po: form.requires_po,
            requires_grn: form.requires_grn,
            requires_delivery_proof: form.requires_delivery_proof,
            requires_quality_certificate: form.requires_quality_certificate,
            requires_signed_invoice: form.requires_signed_invoice,
            requires_gstin: form.requires_gstin,
            price_tolerance_percent: form.price_tolerance_percent || "0",
            quantity_tolerance_percent: form.quantity_tolerance_percent || "0",
            accepted_currency: form.default_currency || "INR",
          },
        }),
      }),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["buyers"] });
      setModalOpen(false);
      setForm(initialBuyerForm);
      setSelectedId(created.id);
      setErrMsg(null);
    },
    onError: (err) => setErrMsg(err instanceof Error ? err.message : "Failed to create buyer"),
  });

  const archiveMutation = useMutation({
    mutationFn: (buyerId: string) => apiFetch(`/api/v1/buyers/${buyerId}`, { method: "PATCH", body: JSON.stringify({ is_active: false }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["buyers"] }),
  });

  return (
    <AppShell>
      <PageHeader title="Buyer relationships" subtitle="Manage counterparties, trade terms, and validation requirements."
        actions={<button className="fp-action fp-action-primary" onClick={() => setModalOpen(true)}><Plus size={15} /> Add buyer</button>} />
      <div className="relationships">
        <section className="relationships-directory">
          <label className="relationship-search"><Search size={15} /><Input aria-label="Search buyers" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search buyers" /></label>
          <label className="relationships-inactive"><input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} /> Include archived buyers</label>
          {buyers.map((buyer) => <button key={buyer.id} className="relationship-row" aria-pressed={selected?.id === buyer.id} onClick={() => setSelectedId(buyer.id)}>
            <span className="relationship-avatar">{buyer.name.trim().split(/\s+/).slice(0,2).map((word) => word[0]).join("")}</span><span><strong>{buyer.name}</strong><small>{buyer.default_currency} · Net {buyer.payment_terms_days}</small></span>
            <StatusBadge status={buyer.is_active ? "ACTIVE" : "ARCHIVED"} />
          </button>)}
          {!buyers.length && <p className="relationship-empty">{isLoading ? "Loading buyers…" : "No buyers match the selected filters."}</p>}
        </section>
        <section className="relationship-profile">
          {selected ? <>
            <div className="relationship-hero">
              <span className="relationship-avatar"><Building2 size={23} /></span>
              <div><h2>{selected.name}</h2><p>{selected.legal_name || selected.default_currency}{selected.gstin ? ` · GSTIN ${selected.gstin}` : ""}</p></div>
            </div>
            <div className="relationship-facts">
              <div><span>Payment terms</span><b>Net {selected.payment_terms_days} days</b></div>
              <div><span>Invoice volume</span><b>{invoices ? invoices.length : "—"}</b></div>
              <div><span>Pending value</span><b>{invoices ? [...outstanding].map(([currency, amount]) => formatCurrency(amount, currency)).join(" · ") || formatCurrency(0, selected.default_currency) : "—"}</b></div>
              <div><span>Open findings</span><b>{invoices?.reduce((sum, invoice) => sum + invoice.open_error_count + invoice.open_warning_count, 0) ?? "—"}</b></div>
            </div>
            <div className="relationship-requirements">
              <h3>Validation requirements</h3>
              {[["Purchase order", selected.requirements?.requires_po], ["Goods receipt", selected.requirements?.requires_grn], ["Delivery proof", selected.requirements?.requires_delivery_proof],
                ["Quality certificate", selected.requirements?.requires_quality_certificate], ["Signed invoice", selected.requirements?.requires_signed_invoice],
                ["Supplier GSTIN", selected.requirements?.requires_gstin], ...(selected.requirements?.document_requirements || []).map((item) => [item.description || item.document_type, item.is_required])]
                .map(([name, required], index) => <div key={index}><span>{name}</span><small data-required={Boolean(required)}>{required && <CheckCircle2 size={13} />}{required ? "Required" : "Optional"}</small></div>)}
              {selected.requirements?.submission_instructions && <p>{selected.requirements.submission_instructions}</p>}
            </div>
            <div className="relationship-actions">
              {selected.is_active && <button className="fp-action" disabled={archiveMutation.isPending} onClick={() => archiveMutation.mutate(selected.id)}><Archive size={14} /> Archive buyer</button>}
              <Link className="fp-action fp-action-primary" href={`/buyers/${selected.id}`}>Open buyer <ArrowUpRight size={14} /></Link>
              {archiveMutation.error && <span role="alert">{archiveMutation.error.message}</span>}
            </div>
          </> : <p className="relationship-empty">Select a buyer to view its profile.</p>}
        </section>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New Buyer Profile" maxWidth="max-w-2xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          {errMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errMsg}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              required
              placeholder="Buyer Name *"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <Input
              placeholder="Legal Entity Name"
              value={form.legal_name}
              onChange={(e) => setForm({ ...form, legal_name: e.target.value })}
            />
            <Input
              placeholder="GSTIN (Optional)"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value })}
            />
            <Select
              value={form.default_currency}
              onChange={(e) => setForm({ ...form, default_currency: e.target.value })}
            >
              <option value="INR">INR</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </Select>
          </div>
          <div className="grid gap-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-950 sm:grid-cols-2">
            {[
              ["requires_po", "Purchase Order Mandatory"],
              ["requires_grn", "GRN Mandatory"],
              ["requires_delivery_proof", "Delivery Proof Mandatory"],
              ["requires_quality_certificate", "Quality Cert Mandatory"],
              ["requires_gstin", "Supplier GSTIN Mandatory"],
            ].map(([k, lbl]) => (
              <label key={k} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(form[k as keyof typeof form])}
                  onChange={(e) => setForm({ ...form, [k]: e.target.checked })}
                />
                {lbl}
              </label>
            ))}
          </div>
          <Textarea
            rows={2}
            placeholder="Notes..."
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              Create Buyer
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
