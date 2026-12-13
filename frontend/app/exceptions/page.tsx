"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowUpRight, ChevronRight, CircleAlert, Clock, FileSearch, Flame, Inbox, ListFilter, Play, Search, ShieldCheck, UserRound } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Input, Modal, PageHeader, Select, StatusBadge, Textarea } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCurrency, formatDate, formatDateTime, formatStatusLabel, parseTimestamp } from "@/lib/format";
import type { BuyerProfile, InvoiceDetail, WorkspaceMember } from "@/types";
import "./investigation.css";

interface ExceptionItem {
  id: string; invoice_id: string; invoice_number: string; buyer_id: string; buyer_name: string;
  currency: string; invoice_amount: string; due_date: string | null;
  finding_code: string; category: string; severity: string; priority: string; title: string; description: string;
  expected_value: string | null; actual_value: string | null; status: string;
  priority_score: number; created_at: string; assigned_user_id: string | null;
  resolutions: { id: string; type: string; reason: string; created_at: string }[];
}

const filters = [
  ["ALL", "All open", Inbox], ["CRITICAL", "Critical", Flame], ["HIGH", "High", CircleAlert],
  ["MEDIUM", "Medium", CircleAlert], ["LOW", "Low", CircleAlert], ["MINE", "Assigned to me", UserRound],
  ["UNASSIGNED", "Unassigned", UserRound], ["RESOLVED", "Resolved", ShieldCheck], ["WAIVED", "Waived", ShieldCheck],
] as const;
type Filter = (typeof filters)[number][0];
const age = (iso: string) => Math.max(0, Math.floor((Date.now() - parseTimestamp(iso).getTime()) / 86_400_000));

function findingValue(value: string | null) {
  const scientific = value?.match(/^(<=|>=|<|>)?\s*(-?\d+(?:\.\d+)?E[+-]?\d{1,2})$/i);
  if (!scientific) return value || "—";
  const prefixes: Record<string, string> = { "<=": "≤ ", ">=": "≥ ", "<": "< ", ">": "> " };
  const number = new Intl.NumberFormat("en-IN", { maximumSignificantDigits: 15 }).format(Number(scientific[2]));
  return (prefixes[scientific[1]] || "") + number;
}

function correction(item: ExceptionItem) {
  switch (item.category) {
    case "PRICE_CHECK": return "Compare the invoice rate with the purchase order and the buyer’s price tolerance.";
    case "QUANTITY_CHECK":
    case "GOODS_RECEIPT": return "Check the remaining order quantity and the accepted goods receipt quantity.";
    case "BUYER_REQUIREMENTS": return "Open the buyer’s requirements and attach the required evidence.";
    case "PURCHASE_ORDER":
    case "PO_MATCHING": return "Verify the linked purchase order and its line references.";
    case "ARITHMETIC": return "Compare the recorded subtotal, tax, and total with the source invoice.";
    default: return "Review the expected value and recorded value, then rerun validation after correcting the invoice.";
  }
}

function Evidence({ item }: { item: ExceptionItem }) {
  const detail = useQuery({ queryKey: ["invoice", item.invoice_id], queryFn: () => apiFetch<InvoiceDetail>(`/api/v1/invoices/${item.invoice_id}`) });
  const buyer = useQuery({ queryKey: ["buyer", item.buyer_id], queryFn: () => apiFetch<BuyerProfile>(`/api/v1/buyers/${item.buyer_id}`) });
  const invoice = detail.data;
  const rules = buyer.data?.requirements;
  return <>
    <section className="case-rules"><h3>Buyer requirements</h3>
      {rules ? <div className="case-requirements">
        {rules.requires_po && <span>Purchase order</span>}{rules.requires_grn && <span>Goods receipt</span>}
        {rules.requires_delivery_proof && <span>Delivery proof</span>}{rules.requires_quality_certificate && <span>Quality certificate</span>}
        {rules.requires_gstin && <span>GSTIN</span>}{rules.document_requirements.filter((doc) => doc.is_required).map((doc) => <span key={doc.id}>{formatStatusLabel(doc.document_type)}</span>)}
        <span>Price ±{rules.price_tolerance_percent}%</span><span>Quantity ±{rules.quantity_tolerance_percent}%</span>
      </div> : <p>{buyer.isLoading ? "Loading requirements…" : "No buyer rules available."}</p>}
    </section>
    <section className="case-evidence"><h3>Source evidence</h3>
      {invoice?.purchase_order_id && <Link className="case-link" href={`/purchase-orders/${invoice.purchase_order_id}`}>Purchase order {invoice.po_number} <ArrowUpRight size={13} /></Link>}
      <Link className="case-link" href={`/invoices/${item.invoice_id}#document`}><FileSearch size={15} /> {invoice?.documents.length ? `Inspect documents (${invoice.documents.length})` : "Open document inspection"} <ArrowUpRight size={13} /></Link>
    </section>
  </>;
}

export default function ExceptionsPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const reduce = useReducedMotion();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("priority");
  const [activeId, setActiveId] = useState("");
  const [modal, setModal] = useState<"resolve" | "waive" | null>(null);
  const [investigating, setInvestigating] = useState(false);
  const detailPanel = useRef<HTMLElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const lastRow = useRef<HTMLButtonElement | null>(null);
  const mobileNavigation = useRef(false);

  useEffect(() => {
    if (!mobileNavigation.current) return;
    mobileNavigation.current = false;
    const focusTarget = investigating ? detailHeading.current : lastRow.current;
    const scrollTarget = investigating ? detailPanel.current : lastRow.current;
    focusTarget?.focus({ preventScroll: true });
    scrollTarget?.scrollIntoView({ block: "start" });
  }, [investigating]);
  const [message, setMessage] = useState("");
  const queue = useQuery({
    queryKey: ["exceptions", "all"],
    queryFn: () => apiFetch<{ items: ExceptionItem[] }>("/api/v1/exceptions?status_filter=ALL"),
  });
  const { data: team } = useQuery({ queryKey: ["workspace-members"], queryFn: () => apiFetch<WorkspaceMember[]>("/api/v1/workspace/members") });
  const items = queue.data?.items || [];
  const open = (item: ExceptionItem) => item.status === "OPEN";
  const matches = (item: ExceptionItem, lane: Filter) => {
    switch (lane) {
      case "ALL": return open(item);
      case "MINE": return open(item) && item.assigned_user_id === user?.user_id;
      case "UNASSIGNED": return open(item) && !item.assigned_user_id;
      case "RESOLVED": return item.status === "RESOLVED";
      case "WAIVED": return item.status === "WAIVED";
      default: return open(item) && item.priority === lane;
    }
  };
  const result = items.filter((item) => matches(item, filter) && `${item.invoice_number} ${item.buyer_name} ${item.title} ${item.category}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => sort === "exposure" ? a.currency.localeCompare(b.currency) || Number(b.invoice_amount) - Number(a.invoice_amount)
      : sort === "age" ? Date.parse(a.created_at) - Date.parse(b.created_at)
      : ["CRITICAL", "HIGH", "MEDIUM", "LOW"].indexOf(a.priority) - ["CRITICAL", "HIGH", "MEDIUM", "LOW"].indexOf(b.priority) || b.priority_score - a.priority_score);
  const active = result.find((item) => item.id === activeId) || result[0];
  function openFinding(id: string, element: HTMLButtonElement) {
    lastRow.current = element;
    mobileNavigation.current = window.matchMedia("(max-width: 1179px)").matches;
    setActiveId(id);
    setInvestigating(true);
  }
  function closeFinding() {
    mobileNavigation.current = true;
    setInvestigating(false);
  }
  const name = (id: string | null) => id ? team?.find((member) => member.user_id === id)?.full_name || "Workspace member" : "Unassigned";
  function refresh() {
    for (const queryKey of [["exceptions"], ["dashboard-summary"], ["dashboard-analytics"], ["invoices"], ["invoice"], ["invoice-runs"], ["buyer"], ["activity"]]) void qc.invalidateQueries({ queryKey });
  }
  const assignment = useMutation({
    mutationFn: ({ id, assigned }: { id: string; assigned: string }) => apiFetch(`/api/v1/exceptions/${id}/assignment`, { method: "PUT", body: JSON.stringify({ assigned_user_id: assigned || null }) }),
    onSuccess: () => { setMessage("Assignment updated."); refresh(); },
  });
  const resolve = useMutation({
    mutationFn: (reason: string) => apiFetch(`/api/v1/invoices/${active?.invoice_id}/findings/${active?.id}/${modal}`, { method: "POST", body: JSON.stringify({ resolution_reason: reason }) }),
    onSuccess: () => { setModal(null); setMessage("Finding updated."); refresh(); },
  });
  const validate = useMutation({
    mutationFn: (id: string) => apiFetch<{run_number:number}>(`/api/v1/invoices/${id}/validate`, { method: "POST" }),
    onSuccess: ({ run_number }) => { setMessage(`Validation run ${run_number} completed.`); refresh(); },
  });

  return <AppShell>
    <PageHeader title="Exception center" subtitle="Investigate validation findings and route work to the right reviewer." />
    <div className="case-topline">
      <span><span className="dash-live" /> {items.filter(open).length} open findings</span>
      <span><Flame size={14} /> {items.filter((item) => matches(item, "CRITICAL")).length} critical</span>
      <span><Clock size={14} /> {items.filter((item) => matches(item, "UNASSIGNED")).length} unassigned</span>
    </div>
    {(message || assignment.error || validate.error || queue.error) && <div className="case-notice" role={assignment.error || validate.error || queue.error ? "alert" : "status"}>{assignment.error?.message || validate.error?.message || queue.error?.message || message}</div>}
    <div className="case-layout" data-investigating={investigating}>
      <label className="case-mobile-filter">Filter findings
        <Select aria-label="Filter findings" value={filter} onChange={(event) => { setFilter(event.target.value as Filter); setInvestigating(false); }}>
          {filters.map(([id, label]) => <option key={id} value={id}>{label} ({items.filter((item) => matches(item, id)).length})</option>)}
        </Select>
      </label>
      <nav className="case-rail" aria-label="Exception filters">
        {filters.map(([id, label, Icon]) => <button type="button" key={id} aria-pressed={filter === id} onClick={() => {
          setFilter(id);
          setInvestigating(false);
        }}><Icon size={15} /><span>{label}</span><b>{items.filter((item) => matches(item, id)).length}</b></button>)}
      </nav>
      <section className="case-queue" aria-label="Exception queue">
        <header className="case-queue-heading"><h2>Findings</h2><span>{result.length} {result.length === 1 ? "result" : "results"}</span></header>
        <div className="case-toolbar">
          <label className="case-search"><Search size={16} /><Input aria-label="Search exceptions" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search findings" /></label>
          <label className="case-sort"><ListFilter size={16} /><Select aria-label="Sort exceptions" value={sort} onChange={(event) => setSort(event.target.value)}><option value="priority">Priority</option><option value="exposure">Exposure</option><option value="age">Oldest</option></Select></label>
        </div>
        {queue.isLoading ? <p className="case-empty" role="status">Loading queue…</p> : result.length ? <div className="case-rows">
          {result.map((item) => <button key={item.id} className="case-row" aria-pressed={active?.id === item.id} onClick={(event) => openFinding(item.id, event.currentTarget)}>
            <span className="case-row-kicker"><b>{item.invoice_number}</b><span className="case-priority" data-level={item.priority}>{formatStatusLabel(item.priority)}</span></span>
            <span className="case-row-title">{item.title}</span>
            <span className="case-row-meta">{item.buyer_name}<span>{name(item.assigned_user_id)} · {age(item.created_at)}d {item.status === "OPEN" ? "open" : formatStatusLabel(item.status).toLowerCase()}</span></span>
            <span className="case-row-value">{formatCurrency(item.invoice_amount, item.currency)}</span>
            <ChevronRight size={17} className="case-row-arrow" />
          </button>)}
        </div> : <p className="case-empty">No findings match this view.</p>}
      </section>
      <aside ref={detailPanel} className="case-investigation" aria-label="Investigation panel">
        <button type="button" className="case-back fp-action" onClick={closeFinding}><ArrowLeft size={17} /> Back to findings</button>
        {active ? <motion.div key={active.id} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }}>
          <header className="case-inspection-heading">
            <div className="case-inspection-meta"><span className="case-priority" data-level={active.priority}>{formatStatusLabel(active.priority)}</span><StatusBadge status={active.status} /><span>{active.invoice_number}</span></div>
            <h2 ref={detailHeading} tabIndex={-1}>{active.title}</h2>
            <p>{formatStatusLabel(active.category)}</p>
          </header>
          <dl className="case-facts"><div><dt>Amount at risk</dt><dd>{formatCurrency(active.invoice_amount, active.currency)}</dd></div><div><dt>Buyer</dt><dd>{active.buyer_name}</dd></div><div><dt>Due date</dt><dd>{formatDate(active.due_date)}</dd></div></dl>
          <section className="case-section">
            <h3>Expected and recorded values</h3>
            <dl className="case-comparison"><div><dt>Expected</dt><dd>{findingValue(active.expected_value)}</dd></div><div><dt>Recorded</dt><dd>{findingValue(active.actual_value)}</dd></div></dl>
            <p>{active.description}</p>
            <p className="case-guidance">{correction(active)}</p>
          </section>
          <div className="case-section case-reference"><Evidence item={active} /></div>
          <section className="case-section case-ownership"><div><h3>Assignment</h3><p>Choose a reviewer for this finding.</p></div><Select aria-label="Assign exception" value={active.assigned_user_id || ""} disabled={!open(active) || assignment.isPending} onChange={(event) => assignment.mutate({ id: active.id, assigned: event.target.value })}>
            <option value="">Unassigned</option>{team?.map((member) => <option key={member.id} value={member.user_id}>{member.full_name || member.email || member.role}</option>)}
          </Select></section>
          <section className="case-section"><h3>Resolution timeline</h3><ol className="case-history">
            <li><b>Finding opened</b><time>{formatDateTime(active.created_at)}</time></li>
            {active.resolutions.map((entry) => <li key={entry.id}><b>{formatStatusLabel(entry.type)}</b><time>{formatDateTime(entry.created_at)}</time><p>{entry.reason}</p></li>)}
          </ol></section>
          <div className="case-buttons">
            <Link className="fp-action" href={`/invoices/${active.invoice_id}`}>Open invoice <ArrowUpRight size={15} /></Link>
            <button className="fp-action" disabled={validate.isPending} onClick={() => validate.mutate(active.invoice_id)}><Play size={15} /> Revalidate</button>
            {open(active) && (["resolve", "waive"] as const).map((mode) => <button key={mode} className={`fp-action capitalize ${mode === "resolve" ? "fp-action-primary" : ""}`} onClick={() => { resolve.reset(); setModal(mode); }}>{mode}</button>)}
          </div>
        </motion.div> : <p className="case-empty">Select a finding to investigate.</p>}
      </aside>
    </div>
    <Modal open={Boolean(modal)} title={modal === "waive" ? "Waive exception" : "Resolve exception"} onClose={() => setModal(null)}>
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); resolve.mutate(String(new FormData(event.currentTarget).get("reason"))); }}>
        <label className="block text-sm">Audit justification<Textarea required minLength={3} rows={4} name="reason" /></label>
        {resolve.error && <p role="alert" className="text-sm text-rose-500">{resolve.error.message}</p>}
        <button type="submit" disabled={resolve.isPending} className="fp-action fp-action-primary">Confirm</button>
      </form>
    </Modal>
  </AppShell>;
}
