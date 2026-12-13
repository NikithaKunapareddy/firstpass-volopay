"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Save } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import {
  Button,
  Card,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/format";
import { BuyerProfile, InvoiceSummary, PurchaseOrder } from "@/types";
import "../relationships.css";

export default function BuyerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [section, setSection] = useState<"requirements" | "profile" | "relationships">("requirements");
  const [docRequirements, setDocRequirements] = useState<Record<string, { is_required: boolean; description: string | null }>>({});
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const { data: buyer, isLoading } = useQuery({
    queryKey: ["buyer", id],
    queryFn: () => apiFetch<BuyerProfile>(`/api/v1/buyers/${id}`),
  });

  const { data: pos } = useQuery({
    queryKey: ["buyer-pos", id],
    queryFn: () => apiFetch<PurchaseOrder[]>(`/api/v1/purchase-orders?buyer_id=${id}`),
  });

  const { data: invoices } = useQuery({
    queryKey: ["buyer-invoices", id],
    queryFn: () => apiFetch<InvoiceSummary[]>(`/api/v1/invoices?buyer_id=${id}`),
  });

  const { data: ruleVersions } = useQuery({
    queryKey: ["buyer-rule-versions", id],
    queryFn: () =>
      apiFetch<
        {
          id: string;
          version_number: number;
          changed_fields: string[];
          changed_by_label: string | null;
          created_at: string;
        }[]
      >(`/api/v1/buyers/${id}/rule-versions`),
  });

  const [profileForm, setProfileForm] = useState({
    name: "",
    legal_name: "",
    gstin: "",
    address: "",
    contact_name: "",
    contact_email: "",
    payment_terms_days: "30",
    default_currency: "INR",
    notes: "",
    is_active: true,
  });

  const [reqForm, setReqForm] = useState({
    requires_po: true,
    requires_grn: false,
    requires_delivery_proof: false,
    requires_quality_certificate: false,
    requires_signed_invoice: false,
    requires_gstin: false,
    requires_valid_po_date: true,
    price_tolerance_percent: "0.00",
    price_tolerance_absolute: "0.00",
    quantity_tolerance_percent: "0.00",
    invoice_date_window_days: "90",
    accepted_currency: "INR",
    submission_instructions: "",
  });

  useEffect(() => {
    if (buyer) {
      setProfileForm({
        name: buyer.name,
        legal_name: buyer.legal_name || "",
        gstin: buyer.gstin || "",
        address: buyer.address || "",
        contact_name: buyer.contact_name || "",
        contact_email: buyer.contact_email || "",
        payment_terms_days: String(buyer.payment_terms_days),
        default_currency: buyer.default_currency,
        notes: buyer.notes || "",
        is_active: buyer.is_active,
      });
      if (buyer.requirements) {
        setDocRequirements(Object.fromEntries(buyer.requirements.document_requirements.map((item) => [
          item.document_type, { is_required: item.is_required, description: item.description },
        ])));
        setReqForm({
          requires_po: buyer.requirements.requires_po,
          requires_grn: buyer.requirements.requires_grn,
          requires_delivery_proof: buyer.requirements.requires_delivery_proof,
          requires_quality_certificate: buyer.requirements.requires_quality_certificate,
          requires_signed_invoice: buyer.requirements.requires_signed_invoice,
          requires_gstin: buyer.requirements.requires_gstin,
          requires_valid_po_date: buyer.requirements.requires_valid_po_date,
          price_tolerance_percent: buyer.requirements.price_tolerance_percent,
          price_tolerance_absolute: buyer.requirements.price_tolerance_absolute,
          quantity_tolerance_percent: buyer.requirements.quantity_tolerance_percent,
          invoice_date_window_days: String(buyer.requirements.invoice_date_window_days),
          accepted_currency: buyer.requirements.accepted_currency,
          submission_instructions: buyer.requirements.submission_instructions || "",
        });
      }
    }
  }, [buyer]);

  const updateProfileMut = useMutation({
    onMutate: () => setSavedBanner(null),
    mutationFn: () =>
      apiFetch(`/api/v1/buyers/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...profileForm,
          payment_terms_days: Number(profileForm.payment_terms_days) || 30,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["buyer", id] });
      setSavedBanner("Buyer profile updated.");
    },
  });

  const updateReqMut = useMutation({
    onMutate: () => setSavedBanner(null),
    mutationFn: () =>
      apiFetch(`/api/v1/buyers/${id}/requirements`, {
        method: "PUT",
        body: JSON.stringify({
          ...reqForm,
          invoice_date_window_days: Number(reqForm.invoice_date_window_days) || 90,
          additional_requirements_json: buyer?.requirements?.additional_requirements_json,
          document_requirements: Object.entries(docRequirements).map(([document_type, requirement]) => ({
            document_type, ...requirement,
          })),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["buyer", id] });
      qc.invalidateQueries({ queryKey: ["buyer-rule-versions", id] });
      setSavedBanner("Buyer invoice requirements saved.");
    },
  });

  if (isLoading || !buyer) {
    return (
      <AppShell>
        <Card className="p-8 text-center text-sm text-slate-500">Loading buyer details...</Card>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mb-4">
        <Link href="/buyers" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Buyers
        </Link>
      </div>

      <PageHeader
        title={buyer.name}
        subtitle={buyer.legal_name || "Buyer validation rules and linked trade records"}
        actions={<StatusBadge status={buyer.is_active ? "ACTIVE" : "CANCELLED"} />}
      />

      {savedBanner && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm text-teal-800">
          <CheckCircle2 className="h-4 w-4" />
          {savedBanner}
        </div>
      )}

      <nav className="fp-segments mb-3" aria-label="Buyer detail sections">
        {([["requirements", "Requirements"], ["profile", "Profile"], ["relationships", "Trade records"]] as const).map(([id, label]) =>
          <button key={id} aria-pressed={section === id} onClick={() => setSection(id)}>{label}</button>)}
      </nav>
      <div className="buyer-detail">
        {section === "profile" && <Card className="p-5">
          <h2 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">Buyer Profile</h2>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Name</label>
                <Input
                  value={profileForm.name}
                  onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Legal Name</label>
                <Input
                  value={profileForm.legal_name}
                  onChange={(e) => setProfileForm({ ...profileForm, legal_name: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">GSTIN</label>
                <Input
                  value={profileForm.gstin}
                  onChange={(e) => setProfileForm({ ...profileForm, gstin: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Payment Terms (Days)</label>
                <Input
                  type="number"
                  value={profileForm.payment_terms_days}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, payment_terms_days: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Contact Name</label>
                <Input
                  value={profileForm.contact_name}
                  onChange={(e) => setProfileForm({ ...profileForm, contact_name: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Contact Email</label>
                <Input
                  value={profileForm.contact_email}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, contact_email: e.target.value })
                  }
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Address</label>
              <Textarea
                rows={2}
                value={profileForm.address}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Notes</label>
              <Textarea
                rows={2}
                value={profileForm.notes}
                onChange={(e) => setProfileForm({ ...profileForm, notes: e.target.value })}
              />
            </div>
            {updateProfileMut.error && (
              <p role="alert" className="text-sm text-rose-500">
                {updateProfileMut.error.message}
              </p>
            )}
            <div className="flex justify-end pt-2">
              <Button variant="violet" onClick={() => updateProfileMut.mutate()} disabled={updateProfileMut.isPending}>
                <Save className="h-4 w-4" />
                Save Profile
              </Button>
            </div>
          </div>
        </Card>}

        {section === "requirements" && <Card className="p-5">
          <h2 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">
            Invoice Validation Requirements
          </h2>
          <div className="space-y-3">
            <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
              {[
                ["requires_po", "Purchase Order Mandatory"],
                ["requires_grn", "Goods Receipt (GRN) Mandatory"],
                ["requires_delivery_proof", "Delivery Proof Mandatory"],
                ["requires_quality_certificate", "Quality Certificate Mandatory"],
                ["requires_signed_invoice", "Signed Invoice PDF Mandatory"],
                ["requires_gstin", "Supplier GSTIN Mandatory"],
                ["requires_valid_po_date", "Enforce PO Valid-Until Date"],
              ].map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 buyer-rule">
                  <input
                    type="checkbox"
                    checked={Boolean(reqForm[key as keyof typeof reqForm])}
                    onChange={(e) => setReqForm({ ...reqForm, [key]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Price Tolerance (%)
                </label>
                <Input
                  value={reqForm.price_tolerance_percent}
                  onChange={(e) =>
                    setReqForm({ ...reqForm, price_tolerance_percent: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Price Tolerance (Absolute)
                </label>
                <Input
                  value={reqForm.price_tolerance_absolute}
                  onChange={(e) =>
                    setReqForm({ ...reqForm, price_tolerance_absolute: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Quantity Tolerance (%)
                </label>
                <Input
                  value={reqForm.quantity_tolerance_percent}
                  onChange={(e) =>
                    setReqForm({ ...reqForm, quantity_tolerance_percent: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Accepted Currency
                </label>
                <Select
                  value={reqForm.accepted_currency}
                  onChange={(e) => setReqForm({ ...reqForm, accepted_currency: e.target.value })}
                >
                  <option value="INR">INR</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </Select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Buyer Submission Instructions
              </label>
              <Textarea
                rows={2}
                value={reqForm.submission_instructions}
                onChange={(e) =>
                  setReqForm({ ...reqForm, submission_instructions: e.target.value })
                }
              />
            </div>

            <div className="buyer-extra-rules">
              <h3>Additional document requirements</h3>
              {["INVOICE_PDF", "PURCHASE_ORDER", "GOODS_RECEIPT", "OTHER"].map((type) => (
                <label key={type} className="buyer-rule">
                  <input type="checkbox" checked={Boolean(docRequirements[type]?.is_required)}
                    onChange={(event) => setDocRequirements({ ...docRequirements, [type]: { is_required: event.target.checked, description: docRequirements[type]?.description || null } })} />
                  {type.replaceAll("_", " ")}
                </label>
              ))}
            </div>
            {updateReqMut.error && <p role="alert" className="text-sm text-rose-500">{updateReqMut.error.message}</p>}

            <div className="flex justify-end pt-2">
              <Button variant="emerald" onClick={() => updateReqMut.mutate()} disabled={updateReqMut.isPending}>
                <Save className="h-4 w-4" />
                Save Requirements
              </Button>
            </div>
          </div>
        </Card>}
      </div>

      {section === "relationships" && <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5 dark:border-[#24344D]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Purchase Orders</h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#24344D]">
            {!pos || pos.length === 0 ? (
              <div className="px-5 py-6 text-xs text-slate-500">No purchase orders for this buyer.</div>
            ) : (
              pos.map((po) => (
                <Link
                  key={po.id}
                  href={`/purchase-orders/${po.id}`}
                  className="flex items-center justify-between px-5 py-3 hover:bg-slate-50 dark:hover:bg-[#101A2B]"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{po.po_number}</p>
                    <p className="text-xs text-slate-500 dark:text-[#9DAEC3]">Issued {formatDate(po.po_date)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {formatCurrency(po.total_amount, po.currency)}
                    </p>
                    <StatusBadge status={po.status} />
                  </div>
                </Link>
              ))
            )}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5 dark:border-[#24344D]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Invoice Cases</h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#24344D]">
            {!invoices || invoices.length === 0 ? (
              <div className="px-5 py-6 text-xs text-slate-500">No invoices for this buyer yet.</div>
            ) : (
              invoices.map((inv) => (
                <Link
                  key={inv.id}
                  href={`/invoices/${inv.id}`}
                  className="flex items-center justify-between px-5 py-3 hover:bg-slate-50 dark:hover:bg-[#101A2B]"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{inv.invoice_number}</p>
                    <p className="text-xs text-slate-500 dark:text-[#9DAEC3]">{formatDate(inv.invoice_date)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {formatCurrency(inv.total_amount, inv.currency)}
                    </p>
                    <StatusBadge status={inv.status} />
                  </div>
                </Link>
              ))
            )}
          </div>
        </Card>
      </div>}

      <Card className="mt-6 overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Rule Configuration Version History
          </h3>
        </div>
        {!ruleVersions || ruleVersions.length === 0 ? (
          <div className="px-5 py-6 text-xs text-slate-500">
            No rule modifications recorded yet. Saving requirements creates an immutable version snapshot.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {ruleVersions.map((v) => (
              <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                <div>
                  <span className="rounded bg-blue-50 px-2 py-0.5 font-mono font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                    v{v.version_number}
                  </span>{" "}
                  <span className="ml-2 text-slate-700 dark:text-slate-300">
                    Changed: {v.changed_fields.join(", ") || "Initial setup"}
                  </span>
                </div>
                <span className="text-slate-500">
                  {v.changed_by_label || "User"} • {formatDate(v.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </AppShell>
  );
}
