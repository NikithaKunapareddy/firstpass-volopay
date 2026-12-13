"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from "@tanstack/react-table";
import { ArrowDownUp, ArrowUpRight, Bookmark, CircleAlert, Download, FileText, Kanban, LayoutGrid, List, Play, Plus, Search } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { AppShell } from "@/components/layout/AppShell";
import { Input, Modal, PageHeader, Select, StatusBadge } from "@/components/ui/primitives";
import { apiFetch, downloadProtectedFile } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCurrency, formatDate } from "@/lib/format";
import type { BuyerProfile, InvoiceSummary } from "@/types";
import "./register.css";

const lanes = [
  { id: "DRAFT", name: "Draft", color: "#8d9bb5", statuses: ["DRAFT"] },
  { id: "BLOCKED", name: "Blocked", color: "#f17c93", statuses: ["BLOCKED", "DISPUTED"] },
  { id: "NEEDS_REVIEW", name: "Review", color: "#f1b962", statuses: ["NEEDS_REVIEW"] },
  { id: "READY_FOR_SUBMISSION", name: "Ready", color: "#4fceab", statuses: ["READY_FOR_SUBMISSION"] },
  { id: "SUBMITTED", name: "Submitted", color: "#6898ff", statuses: ["SUBMITTED", "ACKNOWLEDGED"] },
  { id: "PAID", name: "Paid", color: "#61d4e7", statuses: ["PAID"] },
];
const supportedModes = ["list", "board", "cards"] as const;
type Mode = typeof supportedModes[number];
type SavedView = { name: string; search: string; buyer: string; status: string; mode: Mode };
const canValidate = (status: string) => !["SUBMITTED", "ACKNOWLEDGED", "PAID"].includes(status);

function InvoicePreview({ invoice }: { invoice: InvoiceSummary }) {
  const needsAttention = Boolean(invoice.main_open_issue) || invoice.is_overdue;
  return <Link href={`/invoices/${invoice.id}`} className="invoice-preview" data-attention={needsAttention}>
    <div className="register-preview-title"><span><FileText size={15} />{invoice.invoice_number}</span><ArrowUpRight size={14} /></div>
    <p title={invoice.buyer_name || undefined}>{invoice.buyer_name || "—"}</p>
    <strong>{formatCurrency(invoice.total_amount, invoice.currency)}</strong>
    <small>Due {formatDate(invoice.due_date)}</small>
    {needsAttention ? <p className="invoice-preview-issue"><CircleAlert size={13} /> {invoice.main_open_issue || "Overdue"}</p> : <StatusBadge status={invoice.status} />}
  </Link>;
}

export default function InvoicesWorkspacePage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const reduce = useReducedMotion();
  const [search, setSearch] = useState("");
  const [buyer, setBuyer] = useState("");
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState<Mode>("list");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [saved, setSaved] = useState<SavedView[]>([]);
  const [saveOpen, setSaveOpen] = useState(false);
  const [message, setMessage] = useState("");
  const key = user ? `firstpass.invoice-views.${user.workspace_id}.${user.user_id}` : "";

  useEffect(() => {
    if (!key) return;
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(key) || "[]");
      setSaved(Array.isArray(stored) ? stored.filter((view) => typeof view.name === "string" && supportedModes.includes(view.mode)) : []);
    } catch { setSaved([]); }
  }, [key]);

  const { data: buyers } = useQuery({ queryKey: ["buyers-filter"], queryFn: () => apiFetch<BuyerProfile[]>("/api/v1/buyers") });
  const { data: invoices = [], isLoading, error } = useQuery({
    queryKey: ["invoices"],
    queryFn: () => apiFetch<InvoiceSummary[]>("/api/v1/invoices"),
  });
  const filtered = useMemo(() => invoices.filter((item) =>
    (!buyer || item.buyer_id === buyer) &&
    (!status || lanes.find((lane) => lane.id === status)?.statuses.includes(item.status)) &&
    (!search.trim() || [item.invoice_number, item.supplier_name, item.po_number, item.po_reference_text, item.buyer_name]
      .some((value) => value?.toLowerCase().includes(search.trim().toLowerCase())))
  ), [invoices, buyer, status, search]);
  const bulk = useMutation({
    mutationFn: (ids: string[]) => apiFetch<{ results: { invoice_id: string; ok: boolean; error?: string }[] }>("/api/v1/invoices/bulk-validate", { method: "POST", body: JSON.stringify({ invoice_ids: ids }) }),
    onSuccess: ({ results }) => {
      const failures = results.filter((item) => !item.ok);
      setMessage(failures.length ? `${results.length - failures.length}/${results.length} validated. ${failures[0].error || "Some validations failed."}` : `Validation completed for ${results.length} ${results.length === 1 ? "invoice" : "invoices"}.`);
      setSelected([]);
      for (const queryKey of [["invoices"], ["dashboard-summary"], ["exceptions"], ["dashboard-analytics"]]) void qc.invalidateQueries({ queryKey });
    },
  });
  const visibleSelection = filtered.filter((item) => selected.includes(item.id) && canValidate(item.status));
  const eligible = filtered.filter((item) => canValidate(item.status)).slice(0, 25);
  const selectEligible = <input type="checkbox" aria-label="Select first 25 eligible invoices" disabled={!eligible.length}
    checked={Boolean(eligible.length && eligible.every((item) => selected.includes(item.id)))}
    onChange={(event) => setSelected(event.target.checked ? eligible.map(({ id }) => id) : [])} />;
  const columns: ColumnDef<InvoiceSummary>[] = [
    {
      id: "select", enableSorting: false,
      header: () => selectEligible,
      cell: ({ row }) => <input type="checkbox" aria-label={`Select ${row.original.invoice_number}`}
        checked={selected.includes(row.original.id)}
        disabled={!canValidate(row.original.status) || (visibleSelection.length >= 25 && !selected.includes(row.original.id))}
        onChange={(event) => {
          const ids = visibleSelection.map(({ id }) => id);
          setSelected(event.target.checked ? [...ids, row.original.id] : ids.filter((id) => id !== row.original.id));
        }} />,
    },
    { accessorKey: "invoice_number", header: "Invoice", cell: ({ row }) => <Link className="register-invoice-link" href={`/invoices/${row.original.id}`}><FileText size={16} /><span><b>{row.original.invoice_number}</b><small>{row.original.po_number || row.original.po_reference_text || "—"}</small></span></Link> },
    { accessorKey: "buyer_name", header: "Buyer" },
    { accessorKey: "due_date", header: "Due date", cell: ({ row }) => <span className={row.original.is_overdue ? "register-overdue" : ""}>{formatDate(row.original.due_date)}</span> },
    { id: "amount", accessorFn: (row) => Number(row.total_amount), header: "Invoice amount", sortingFn: (a, b) => a.original.currency.localeCompare(b.original.currency) || Number(a.original.total_amount) - Number(b.original.total_amount), cell: ({ row }) => <b>{formatCurrency(row.original.total_amount, row.original.currency)}</b> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { accessorKey: "main_open_issue", header: "Open issue", cell: ({ row }) => <span className="register-issue" title={row.original.main_open_issue || undefined}>{row.original.main_open_issue || "—"}</span> },
    { id: "actions", header: "Actions", enableSorting: false, cell: ({ row }) => <div className="register-row-actions">
      {canValidate(row.original.status) && <button className="fp-icon" title="Validate" aria-label={`Validate ${row.original.invoice_number}`} disabled={bulk.isPending} onClick={() => bulk.mutate([row.original.id])}><Play size={14} /></button>}
      <button className="fp-icon" title="Download evidence" aria-label={`Download ${row.original.invoice_number} evidence`} onClick={() => {
        void downloadProtectedFile(`/api/v1/invoices/${row.original.id}/report?format=pdf`, `firstpass-evidence-${row.original.invoice_number}.pdf`).catch((cause: Error) => setMessage(cause.message));
      }}><Download size={14} /></button>
    </div> },
  ];
  const mobileLabels: Record<string, string> = {
    buyer_name: "Buyer", due_date: "Due date", amount: "Amount", status: "Status", main_open_issue: "Open issue",
  };
  const table = useReactTable({ data: filtered, columns, state: { sorting }, onSortingChange: setSorting, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel() });
  const sorted = table.getRowModel().rows.map(({ original }) => original);
  function persist(views: SavedView[]) { setSaved(views); localStorage.setItem(key, JSON.stringify(views)); }

  return <AppShell>
    <PageHeader title="Invoices" subtitle="Track invoices from draft through payment." actions={<Link className="fp-action fp-action-primary" href="/invoices/new"><Plus size={16} /> New invoice</Link>} />
    <div className="register-lanes" aria-label="Filter invoice status">
      {[{ id: "", name: "All invoices", color: "var(--fp-blue)", statuses: [] }, ...lanes].map((lane) => <button key={lane.id}
        aria-pressed={status === lane.id} onClick={() => { setStatus(lane.id); setSelected([]); }} style={{ "--lane": lane.color } as React.CSSProperties}>
        <span>{lane.name}</span><b>{lane.id ? invoices.filter((item) => lane.statuses.includes(item.status)).length : invoices.length}</b>
      </button>)}
    </div>
    <div className="register-toolbar">
      <label className="register-search"><Search size={16} /><Input aria-label="Search invoices" placeholder="Invoice, supplier, buyer or PO" value={search} onChange={(event) => { setSearch(event.target.value); setSelected([]); }} /></label>
      <Select aria-label="Filter by buyer" value={buyer} onChange={(event) => { setBuyer(event.target.value); setSelected([]); }}><option value="">All buyers</option>{buyers?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select>
      <button className="fp-action" onClick={() => setSaveOpen(true)} disabled={!key}><Bookmark size={14} /> Saved views</button>
      <div className="fp-segments register-mode" aria-label="Invoice display mode">
        {([[ "list", "List", List ], [ "board", "Board", Kanban ], [ "cards", "Cards", LayoutGrid ]] as const).map(([id, name, Icon]) => <button key={id} aria-pressed={mode === id} onClick={() => setMode(id)}><Icon size={14} /> {name}</button>)}
      </div>
    </div>
    <div className="register-result">
      <span aria-live="polite">{filtered.length} {filtered.length === 1 ? "invoice" : "invoices"}</span>
      <label className={mode === "list" ? "register-list-sort" : undefined}>Sort <select aria-label="Sort invoices" value={sorting[0]?.id || ""} onChange={(event) => setSorting(event.target.value ? [{ id: event.target.value, desc: false }] : [])}><option value="">Recently updated</option><option value="due_date">Due date</option><option value="invoice_number">Invoice number</option><option value="amount">Amount</option><option value="buyer_name">Buyer</option><option value="status">Status</option></select></label>
      {mode === "list" && visibleSelection.length > 0 && <button className="fp-action" disabled={bulk.isPending} onClick={() => bulk.mutate(visibleSelection.map(({ id }) => id))}><Play size={14} /> Validate selected ({visibleSelection.length})</button>}
    </div>
    {(message || bulk.error || error) && <p className="register-message" role={bulk.error || error ? "alert" : "status"}>{bulk.error?.message || error?.message || message}</p>}
    {isLoading ? <div className="dash-skeleton animate-pulse" role="status" aria-label="Loading invoices" /> : !filtered.length ? <p className="register-empty">No invoices match these filters.</p> :
      <motion.div key={mode} initial={reduce ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
        {mode === "list" ? <div className="register-table">
          <label className="register-mobile-select">{selectEligible} Select eligible invoices</label>
          <table aria-label="Invoices" className="fp-adaptive-table register-table-grid" role="table">
            <thead role="rowgroup">{table.getHeaderGroups().map((group) => <tr key={group.id} role="row">{group.headers.map((cell) => <th key={cell.id} scope="col" role="columnheader">
              {cell.column.getCanSort() ? <button onClick={cell.column.getToggleSortingHandler()}>{flexRender(cell.column.columnDef.header, cell.getContext())}<ArrowDownUp size={12} /></button> : flexRender(cell.column.columnDef.header, cell.getContext())}</th>)}</tr>)}</thead>
            <tbody role="rowgroup">{table.getRowModel().rows.map((row) => <tr key={row.id} role="row">{row.getVisibleCells().map((cell) => <td key={cell.id} role="cell" data-column={cell.column.id} data-empty={cell.column.id === "main_open_issue" && !row.original.main_open_issue ? "true" : undefined}>
              {mobileLabels[cell.column.id] && <span className="fp-mobile-table-label">{mobileLabels[cell.column.id]}</span>}
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </td>)}</tr>)}</tbody>
          </table>
        </div> : mode === "board" ? <div className="register-board" aria-label="Invoice kanban board">
          {lanes.map((lane) => {
            const items = sorted.filter((item) => lane.statuses.includes(item.status));
            return <section key={lane.id} style={{ "--lane": lane.color } as React.CSSProperties}>
              <h2>{lane.name}<small>{items.length}</small></h2>
              {items.length ? items.map((invoice) => <InvoicePreview key={invoice.id} invoice={invoice} />) : <p>No invoices</p>}
            </section>;
          })}
        </div> : <div className="register-cards">{sorted.map((invoice) => <InvoicePreview key={invoice.id} invoice={invoice} />)}</div>}
      </motion.div>}
    <Modal open={saveOpen} onClose={() => setSaveOpen(false)} title="Saved invoice views">
      <ul className="register-saved">{saved.map((view) => <li key={view.name}>
        <button className="fp-action" onClick={() => { setSearch(view.search); setBuyer(view.buyer); setStatus(view.status); setMode(view.mode); setSelected([]); setSaveOpen(false); }}>{view.name}</button>
        <button className="fp-icon" aria-label={`Remove ${view.name}`} onClick={() => persist(saved.filter((item) => item.name !== view.name))}>×</button>
      </li>)}</ul>
      <form className="register-save-form" onSubmit={(event) => {
        event.preventDefault();
        const name = String(new FormData(event.currentTarget).get("name") || "").trim();
        if (!name) return;
        persist([...saved.filter((item) => item.name !== name), { name, search, buyer, status, mode }]);
        setSaveOpen(false);
      }}><Input name="name" required maxLength={50} aria-label="View name" placeholder="Name this view" /><button className="fp-action fp-action-primary" type="submit">Save current view</button></form>
    </Modal>
  </AppShell>;
}
