"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, PackageCheck } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import {
  Button,
  Card,
  Input,
  Modal,
  PageHeader,
  StatusBadge,
} from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/format";
import { InvoiceSummary, PurchaseOrder } from "@/types";
import "../procurement.css";

export default function PurchaseOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [grnModal, setGrnModal] = useState(false);
  const [grnNumber, setGrnNumber] = useState("");
  const [receivedDate, setReceivedDate] = useState(() => new Date().toLocaleDateString("sv-SE"));
  const [grnQtys, setGrnQtys] = useState<Record<string, string>>({});

  const { data: po, isLoading } = useQuery({
    queryKey: ["po", id],
    queryFn: () => apiFetch<PurchaseOrder>(`/api/v1/purchase-orders/${id}`),
  });

  const { data: invoices } = useQuery({
    queryKey: ["invoices", "purchase-order", id],
    queryFn: () => apiFetch<InvoiceSummary[]>(`/api/v1/invoices?purchase_order_id=${id}`),
  });

  const cancelMut = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/purchase-orders/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "CANCELLED" }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["po", id] }),
  });

  const grnMut = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/purchase-orders/${id}/goods-receipts`, {
        method: "POST",
        body: JSON.stringify({
          grn_number: grnNumber,
          received_date: receivedDate,
          lines: (po?.lines || []).map((l) => {
            const qty = grnQtys[l.id] ?? String(l.ordered_quantity);
            return {
              purchase_order_line_id: l.id,
              received_quantity: qty,
              accepted_quantity: qty,
              rejected_quantity: "0",
            };
          }),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["po", id] });
      setGrnModal(false);
      setGrnNumber("");
    },
  });

  if (isLoading || !po) {
    return (
      <AppShell>
        <div className="h-72 animate-pulse rounded-2xl bg-slate-200/50 dark:bg-[#152238]" />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mb-4">
        <Link
          href="/purchase-orders"
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-[#9DAEC3] dark:hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Purchase Orders
        </Link>
      </div>

      <PageHeader
        title={`Purchase Order ${po.po_number}`}
        subtitle={`Buyer: ${po.buyer_name} • Issued ${formatDate(po.po_date)} • Valid until ${formatDate(po.valid_until)}`}
        actions={
          <>
            <StatusBadge status={po.status} />
            <Button variant="emerald" size="sm" onClick={() => { grnMut.reset(); setGrnModal(true); }}>
              <PackageCheck className="h-4 w-4" />
              Record GRN
            </Button>
            {po.status !== "CANCELLED" && (
              <Button variant="danger" size="sm" disabled={cancelMut.isPending} onClick={() => cancelMut.mutate()}>
                Mark Cancelled
              </Button>
            )}
          </>
        }
      />

      {cancelMut.error && (
        <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
          {cancelMut.error.message}
        </div>
      )}

      <dl className="procurement-summary"><div><dt>Order total</dt><dd>{formatCurrency(po.total_amount, po.currency)}</dd></div>
        <div><dt>Issued</dt><dd>{formatDate(po.po_date)}</dd></div><div><dt>Valid until</dt><dd>{formatDate(po.valid_until)}</dd></div>
        <div><dt>Payment terms</dt><dd>Net {po.payment_terms_days} days</dd></div></dl>

      <section className="procurement-ledger procurement-detail">
        <h2>Line utilization</h2>
        <div className="procurement-labels"><span>Description</span><span>Quantity utilization</span><span>Unit price</span><span>Accepted on GRN</span><span>Line total</span></div>
        {po.lines.map((line) => <article className="procurement-row" key={line.id}>
          <div><b>{line.description}</b><small>{line.item_code || "—"}</small></div>
          <div className="procurement-utilization"><div><b>{Number(line.billed_quantity)} / {Number(line.ordered_quantity)}</b><small>{Number(line.remaining_quantity)} remaining</small></div>
            <progress aria-label={`Quantity utilized for ${line.description}`} max={Number(line.ordered_quantity) || 1} value={Math.min(Number(line.billed_quantity), Number(line.ordered_quantity))} /></div>
          <div><span className="procurement-mobile-label">Unit price</span><b>{formatCurrency(line.unit_price, po.currency)}</b></div>
          <div><span className="procurement-mobile-label">Accepted on GRN</span>{line.accepted_grn_quantity === null ? "—" : Number(line.accepted_grn_quantity)}</div>
          <div><span className="procurement-mobile-label">Line total</span><b>{formatCurrency(line.line_total, po.currency)}</b></div>
        </article>)}
      </section>
      <section className="procurement-ledger procurement-detail">
        <h2>Associated invoices</h2>
        {invoices?.length ? invoices.map((invoice) => <Link className="procurement-association" key={invoice.id} href={`/invoices/${invoice.id}#purchase-order`}>
          <b>{invoice.invoice_number}</b><span>{formatCurrency(invoice.total_amount, invoice.currency)}</span><StatusBadge status={invoice.status} /><span>Compare lines →</span>
        </Link>) : <p className="procurement-empty">{invoices ? "No associated invoices." : "Loading linked invoices…"}</p>}
      </section>

      <Card className="overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-[#24344D]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Recorded Goods Receipts (GRN)
          </h2>
        </div>
        {po.goods_receipts.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500 dark:text-[#9DAEC3]">
            No Goods Receipt Notes recorded yet for this PO.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#24344D]">
            {po.goods_receipts.map((grn) => (
              <div key={grn.id} className="flex items-center justify-between px-5 py-3.5">
                <div>
                  <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                    {grn.grn_number}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-[#9DAEC3]">
                    Received {formatDate(grn.received_date)} • {grn.notes || "Accepted"}
                  </p>
                </div>
                <StatusBadge status={grn.status} />
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={grnModal} onClose={() => setGrnModal(false)} title="Record Goods Receipt (GRN)">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            grnMut.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                GRN Number *
              </label>
              <Input
                required
                placeholder="e.g. GRN-102"
                value={grnNumber}
                onChange={(e) => setGrnNumber(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Received Date *
              </label>
              <Input
                type="date"
                required
                value={receivedDate}
                onChange={(e) => setReceivedDate(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Accepted Quantities
            </p>
            {po.lines.map((line) => (
              <div
                key={line.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 dark:border-[#24344D]"
              >
                <div className="text-xs">
                  <p className="font-medium text-slate-800 dark:text-white">{line.description}</p>
                  <p className="text-slate-500">Ordered: {Number(line.ordered_quantity)}</p>
                </div>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  className="w-28 text-right"
                  value={grnQtys[line.id] ?? line.ordered_quantity}
                  onChange={(e) => setGrnQtys({ ...grnQtys, [line.id]: e.target.value })}
                />
              </div>
            ))}
          </div>
          {grnMut.error && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {grnMut.error.message}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setGrnModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="emerald" disabled={grnMut.isPending}>
              {grnMut.isPending ? "Recording..." : "Save GRN"}
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
