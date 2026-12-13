"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, Award, CircleAlert, Download, FileText, GitBranch, History, Pencil, Play, Send, Upload } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { InvoiceInspection } from "@/components/documents/InvoiceInspection";
import type { ReviewField } from "@/components/documents/pdf-evidence";
import { ValidationPipelineFlow } from "@/components/workflow/ValidationPipelineFlow";
import { Input, Modal, Select, StatusBadge, Textarea } from "@/components/ui/primitives";
import { apiFetch, downloadProtectedFile } from "@/lib/api";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/format";
import type { InvoiceDetail, ValidationFinding, ValidationRun } from "@/types";
import "./inspection.css";

const tabs = [
  { id: "document", name: "Document inspection", icon: FileText },
  { id: "findings", name: "Findings", icon: CircleAlert },
  { id: "purchase-order", name: "PO match", icon: GitBranch },
  { id: "workflow", name: "Validation workflow", icon: Play },
  { id: "history", name: "Run history", icon: History },
] as const;
type Tab = (typeof tabs)[number]["id"];
const editableHeaders = [
  ["invoice_number", "Invoice number", "text"], ["supplier_name", "Supplier", "text"],
  ["supplier_gstin", "Supplier GSTIN", "text"], ["invoice_date", "Invoice date", "date"],
  ["due_date", "Due date", "date"], ["po_reference_text", "PO reference", "text"],
  ["subtotal", "Subtotal", "number"], ["tax_amount", "Tax", "number"], ["total_amount", "Total payable", "number"],
] as const;
const lineFields = [["item_code", "Item code"], ["description", "Description"], ["quantity", "Quantity"], ["unit_price", "Unit price"], ["tax_rate", "Tax rate"]] as const;

function InvoiceEditor({ invoice, field, onSave, error, busy }: {
  invoice: InvoiceDetail; field: ReviewField | null; onSave: (payload: object) => void; error?: string; busy: boolean;
}) {
  const key = field?.key === "po_reference" ? "po_reference_text" : field?.key;
  const headers = editableHeaders.filter(([name]) => !key || key === name);
  const lines = invoice.lines.filter((line) => !key || key.startsWith(line.id + "."));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const payload: Record<string, unknown> = {};
    for (const [name] of headers) {
      const original = invoice[name] || (name === "po_reference_text" ? invoice.po_number : "") || "";
      const value = String(data.get(name) ?? "").trim();
      if (original !== value) {
        payload[name] = value || null;
        if (name === "po_reference_text" && !value) payload.purchase_order_id = null;
      }
    }
    let editedLine = false;
    const editedLines = invoice.lines.map((line) => {
      const { id } = line;
      const input = {
        purchase_order_line_id: line.purchase_order_line_id, item_code: line.item_code,
        description: line.description, quantity: line.quantity, unit_price: line.unit_price,
        discount_amount: line.discount_amount, tax_rate: line.tax_rate,
      };
      for (const [attr] of lineFields) {
        const value = data.get(`${id}.${attr}`);
        if (value !== null && String(value).trim() !== String(line[attr] ?? "")) {
          editedLine = true;
          input[attr] = String(value).trim();
        }
      }
      return input;
    });
    if (editedLine) payload.lines = editedLines;
    onSave(payload);
  }

  return <form onSubmit={submit} className="invoice-form">
    {!!headers.length && <div className="invoice-form-grid">{headers.map(([name, label, type]) => <label key={name}>
      {label}<Input name={name} type={type} step={type === "number" ? ".01" : undefined}
        required={name !== "due_date" && name !== "supplier_gstin" && name !== "po_reference_text"}
        defaultValue={invoice[name] || (name === "po_reference_text" ? invoice.po_number || "" : "")} />
    </label>)}</div>}
    {lines.map((line, index) => <fieldset key={line.id} className="invoice-form-grid">
      <legend>{key ? field?.label : `Line item ${index + 1}`}</legend>
      {lineFields.filter(([attr]) => !key || key === `${line.id}.${attr}`).map(([attr, label]) => <label key={attr}>
        {label}<Input name={`${line.id}.${attr}`} defaultValue={line[attr] || ""} required={attr !== "item_code"}
          type={["item_code", "description"].includes(attr) ? "text" : "number"} step="any" />
      </label>)}
    </fieldset>)}
    {error && <p role="alert" className="text-rose-500">{error}</p>}
    <div className="invoice-form-footer"><button className="fp-action fp-action-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button></div>
  </form>;
}

interface PurchaseOrderMatch {
  order: { id: string; number: string; currency: string } | null;
  lines: {
    id: string; description: string; invoice_quantity: number; invoice_price: number;
    ordered_price: number | null; remaining: number | null; price_diff: number | null;
    quantity_diff: number | null; match_error: string | null;
  }[];
}

function PoMatch({ invoice }: { invoice: InvoiceDetail }) {
  const match = useQuery({
    queryKey: ["invoice-po-match", invoice.id],
    queryFn: () => apiFetch<PurchaseOrderMatch>(`/api/v1/invoices/${invoice.id}/po-match`),
  });
  const order = match.data?.order;
  if (!order) return <div className="inspect-empty">{match.error?.message || (match.isLoading ? "Loading matching lines…" : "No purchase order linked to this invoice.")}</div>;
  return <section className="inspect-standalone">
    <div className="inspect-section-heading"><div><h2>{order.number}</h2><p>Compare recorded quantities and prices against the linked order.</p></div><Link href={`/purchase-orders/${order.id}`} className="fp-action">Open purchase order <ArrowUpRight size={14} /></Link></div>
    <div className="inspect-match">
      {match.data?.lines.map((line) => {
        const difference = line.price_diff !== 0 || Number(line.quantity_diff) > 0;
        return <article key={line.id}>
          <h3>{line.description} <StatusBadge status={line.match_error ? "MISSING" : difference ? "DIFFERENCE" : "MATCHED"} /></h3>
          {line.match_error && <p className="text-xs text-amber-500">{line.match_error}</p>}
          <dl><div><dt>Invoice quantity</dt><dd>{line.invoice_quantity}</dd></div>
          <div><dt>Available before invoice</dt><dd className={Number(line.quantity_diff) > 0 ? "text-amber-500" : ""}>{line.remaining ?? "—"}</dd></div>
          <div><dt>Invoice unit price</dt><dd>{formatCurrency(line.invoice_price, invoice.currency)}</dd></div>
          <div><dt>Ordered unit price</dt><dd className={line.price_diff ? "text-amber-500" : ""}>{line.ordered_price === null ? "—" : formatCurrency(line.ordered_price, order.currency)}</dd></div></dl>
          {(line.price_diff || Number(line.quantity_diff) > 0) && <p className="mt-1 text-xs text-amber-500">{line.price_diff ? `Unit price variance ${formatCurrency(line.price_diff, order.currency)}. ` : ""}{Number(line.quantity_diff) > 0 ? `Line quantities exceed the order balance by ${line.quantity_diff}.` : ""}</p>}
        </article>;
      })}
    </div>
  </section>;
}

export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("document");
  const [message, setMessage] = useState("");
  const [edit, setEdit] = useState<{ field: ReviewField | null } | null>(null);
  const [upload, setUpload] = useState(false);
  const [findingAction, setFindingAction] = useState<{ item: ValidationFinding; mode: "resolve" | "waive" } | null>(null);
  const path = `/api/v1/invoices/${id}`;

  useEffect(() => {
    const sync = () => {
      const selected = tabs.find((item) => `#${item.id}` === window.location.hash);
      setTab(selected?.id || "document");
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const detail = useQuery({ queryKey: ["invoice", id], queryFn: () => apiFetch<InvoiceDetail>(path) });
  const invoice = detail.data;
  const { data: runs } = useQuery({
    queryKey: ["invoice-runs", id], queryFn: () => apiFetch<ValidationRun[]>(path + "/validation-runs"),
  });
  const { data: cert } = useQuery({
    queryKey: ["invoice-cert", id], queryFn: () => apiFetch<{ certificate: { certificate_code: string } | null }>(path + "/certificate"),
  });

  function refresh() {
    for (const queryKey of [["invoice", id], ["invoice-runs", id], ["invoice-cert", id], ["invoice-field-review", id], ["invoice-po-match", id], ["invoices"], ["dashboard-summary"], ["dashboard-analytics"], ["exceptions"], ["documents"], ["activity"]]) {
      void qc.invalidateQueries({ queryKey });
    }
  }

  const validate = useMutation({
    mutationFn: () => apiFetch<ValidationRun>(path + "/validate", { method: "POST" }),
    onSuccess: (run) => { refresh(); setMessage(`Run ${run.run_number} completed. ${run.passed_checks} of ${run.total_checks} checks passed.`); },
  });
  const editInvoice = useMutation({
    mutationFn: (payload: object) => apiFetch<InvoiceDetail>(path, { method: "PATCH", body: JSON.stringify(payload) }),
    onSuccess: (updated) => { qc.setQueryData(["invoice", id], updated); setEdit(null); refresh(); setMessage("Invoice saved. Rerun validation to check the changes."); },
  });
  const attach = useMutation({
    mutationFn: (data: FormData) => apiFetch(path + "/documents", { method: "POST", body: data }),
    onSuccess: () => { setUpload(false); refresh(); setMessage("Document attached."); },
  });
  const resolve = useMutation({
    mutationFn: (reason: string) => apiFetch(`${path}/findings/${findingAction?.item.id}/${findingAction?.mode}`,
      { method: "POST", body: JSON.stringify({ resolution_reason: reason }) }),
    onSuccess: () => { setFindingAction(null); refresh(); setMessage("Finding updated."); },
  });
  const changeStatus = useMutation({
    mutationFn: (action: string) => apiFetch(`${path}/${action}`, { method: "POST" }),
    onSuccess: () => { refresh(); setMessage("Invoice status updated."); },
  });

  if (!invoice) return <AppShell>{detail.isError ? <p role="alert" className="inspect-empty">{detail.error.message}</p> : <div role="status" aria-label="Loading invoice" className="dash-skeleton animate-pulse" />}</AppShell>;

  const latest = runs?.[0] || null;
  const findings = latest?.findings || [];
  const canEdit = !["SUBMITTED", "ACKNOWLEDGED", "PAID"].includes(invoice.status);
  function openEdit(field: ReviewField | null) { editInvoice.reset(); setEdit({ field }); }
  function chooseTab(value: Tab) { setTab(value); window.history.replaceState(null, "", `#${value}`); }

  return (
    <AppShell>
      <header className="invoice-heading">
        <div>
          <Link className="invoice-back" href="/invoices"><ArrowLeft size={14} /> All invoices</Link>
          <div className="invoice-title"><h1>{invoice.invoice_number}</h1><StatusBadge status={invoice.status} /></div>
          <p>{invoice.supplier_name} <ChevronInline /> {invoice.buyer_name}</p>
        </div>
        <div className="invoice-heading-actions">
          <button className="fp-action" onClick={() => { attach.reset(); setUpload(true); }}><Upload size={14} /> Attach file</button>
          {canEdit && <button className="fp-action" onClick={() => openEdit(null)}><Pencil size={14} /> Edit invoice</button>}
          <button className="fp-action fp-action-primary" disabled={validate.isPending} onClick={() => validate.mutate()}><Play size={14} /> {validate.isPending ? "Validating…" : "Run validation"}</button>
        </div>
      </header>
      <dl className="invoice-facts">
        <div><dt>Total payable</dt><dd>{formatCurrency(invoice.total_amount, invoice.currency)}</dd></div>
        <div><dt>Due date</dt><dd>{formatDate(invoice.due_date)}</dd></div>
        <div><dt>Purchase order</dt><dd>{invoice.purchase_order_id ? <Link href={`/purchase-orders/${invoice.purchase_order_id}`}>{invoice.po_number || "Open"} <ArrowUpRight size={13} /></Link> : invoice.po_reference_text || "—"}</dd></div>
        <div><dt>Latest validation</dt><dd>{latest ? `${latest.passed_checks} / ${latest.total_checks} checks passed` : "Pending"}</dd></div>
      </dl>

      <div className="invoice-tabs" aria-label="Invoice workspace views">
        {tabs.map(({ id: key, name, icon: Icon }) => <button key={key} aria-pressed={tab === key} onClick={() => chooseTab(key)}><Icon size={15} />{name}{key === "findings" && !!findings.length && <small>{findings.filter((item) => item.status === "OPEN").length}</small>}</button>)}
      </div>
      {(message || validate.error || changeStatus.error) && <div className="invoice-notice" role={validate.error || changeStatus.error ? "alert" : "status"}><span>{validate.error?.message || changeStatus.error?.message || message}</span><button onClick={() => { setMessage(""); validate.reset(); changeStatus.reset(); }}>Dismiss</button></div>}

      {tab === "document" && <InvoiceInspection invoice={invoice} latestRun={latest} onUpload={() => { attach.reset(); setUpload(true); }} onEdit={openEdit} />}
      {tab === "purchase-order" && <PoMatch invoice={invoice} />}
      {tab === "workflow" && <section className="inspect-standalone"><div className="inspect-section-heading"><div><h2>Validation workflow</h2><p>{latest ? `Run ${latest.run_number} · ${formatDateTime(latest.completed_at)}` : "Run validation to populate the workflow."}</p></div></div>
        <ValidationPipelineFlow invoiceNumber={invoice.invoice_number} latestRun={latest} findings={findings} />
      </section>}
      {tab === "history" && <section className="inspect-standalone"><div className="inspect-section-heading"><h2>Validation runs</h2></div>
        {runs?.length ? <ul className="inspect-history">{runs.map((run) => <li key={run.id}><History size={17} /><strong>Run {run.run_number}</strong><span>{formatDateTime(run.started_at)}</span><span>{run.passed_checks}/{run.total_checks} checks passed</span><StatusBadge status={run.overall_status} /></li>)}</ul> : <p className="inspect-empty">No runs yet.</p>}
      </section>}
      {tab === "findings" && <section className="inspect-standalone"><div className="inspect-section-heading"><h2>Validation findings</h2></div>
        {findings.length ? <div className="inspect-findings">{findings.map((finding) => <article key={finding.id}>
          <CircleAlert size={17} className={finding.severity === "ERROR" ? "text-rose-500" : "text-amber-500"} />
          <div><h3>{finding.title}</h3><p>{finding.description}</p><details><summary>Details</summary><p>Expected {finding.expected_value ?? "—"} · Actual {finding.actual_value ?? "—"}</p>{finding.resolutions.map((entry) => <p key={entry.id}>{formatDateTime(entry.created_at)} · {entry.resolution_reason}</p>)}</details></div>
          <StatusBadge status={finding.status} />
          {finding.status === "OPEN" && <div className="inspect-finding-actions">{(["resolve", "waive"] as const).map((mode) => <button key={mode} className="fp-action capitalize" onClick={() => { resolve.reset(); setFindingAction({ item: finding, mode }); }}>{mode}</button>)}</div>}
        </article>)}</div> : <p className="inspect-empty">{latest ? "No findings in the latest run." : "Run validation to inspect findings."}</p>}
      </section>}

      <div className="invoice-lifecycle">
        <span>{cert?.certificate ? `Certificate ${cert.certificate.certificate_code}` : "Submission evidence"}</span>
        <button className="fp-action" onClick={() => { void downloadProtectedFile(path + "/report?format=pdf", `firstpass-evidence-${invoice.invoice_number}.pdf`).catch((error: Error) => setMessage(error.message)); }}><Download size={14} /> Export report</button>
        {invoice.status === "READY_FOR_SUBMISSION" && <>
          <button className="fp-action" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate("certificate")}><Award size={14} /> Issue certificate</button>
          <button className="fp-action fp-action-primary" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate("mark-submitted")}><Send size={14} /> Mark submitted</button>
        </>}
        {invoice.status === "SUBMITTED" && <>
          <button className="fp-action" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate("mark-disputed")}>Mark disputed</button>
          <button className="fp-action fp-action-primary" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate("mark-acknowledged")}>Record acknowledgement</button>
        </>}
        {invoice.status === "ACKNOWLEDGED" && <>
          <button className="fp-action" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate("mark-disputed")}>Mark disputed</button>
          <button className="fp-action fp-action-primary" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate("mark-paid")}>Record payment</button>
        </>}
        {invoice.status === "DISPUTED" && <>
          <button className="fp-action" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate("mark-ready")}>Mark ready</button>
          <button className="fp-action fp-action-primary" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate("mark-submitted")}><Send size={14} /> Resubmit</button>
        </>}
      </div>

      <Modal open={Boolean(edit)} title={edit?.field ? `Edit ${edit.field.label.toLowerCase()}` : "Edit invoice"} onClose={() => setEdit(null)} maxWidth="max-w-2xl">
        {edit && <InvoiceEditor invoice={invoice} field={edit.field} busy={editInvoice.isPending} error={editInvoice.error?.message} onSave={(payload) => Object.keys(payload).length ? editInvoice.mutate(payload) : setEdit(null)} />}
      </Modal>
      <Modal open={upload} title="Attach a document" onClose={() => setUpload(false)}>
        <form className="invoice-form" onSubmit={(event) => { event.preventDefault(); attach.mutate(new FormData(event.currentTarget)); }}>
          <label>Document type<Select name="document_type"><option value="INVOICE_PDF">Invoice PDF</option><option value="DELIVERY_PROOF">Delivery proof</option><option value="PURCHASE_ORDER">Purchase order</option><option value="GOODS_RECEIPT">Goods receipt</option><option value="QUALITY_CERTIFICATE">Quality certificate</option><option value="SIGNED_INVOICE">Signed invoice</option><option value="OTHER">Other</option></Select></label>
          <label>Document<Input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.webp" /></label>
          {attach.error && <p role="alert" className="text-rose-500">{attach.error.message}</p>}
          <button className="fp-action fp-action-primary" type="submit" disabled={attach.isPending}>{attach.isPending ? "Uploading…" : "Upload document"}</button>
        </form>
      </Modal>
      <Modal open={Boolean(findingAction)} title={findingAction?.mode === "waive" ? "Waive finding" : "Resolve finding"} onClose={() => setFindingAction(null)}>
        <form className="invoice-form" onSubmit={(event) => { event.preventDefault(); resolve.mutate(String(new FormData(event.currentTarget).get("reason") || "")); }}>
          <label>Audit justification<Textarea name="reason" rows={3} minLength={3} required /></label>
          {resolve.error && <p role="alert" className="text-rose-500">{resolve.error.message}</p>}
          <button className="fp-action fp-action-primary" type="submit" disabled={resolve.isPending}>Confirm</button>
        </form>
      </Modal>
    </AppShell>
  );
}

function ChevronInline() { return <span aria-hidden="true">→</span>; }
