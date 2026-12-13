"use client";

import { useState, type DragEvent } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, FileImage, FileText, FolderOpen, Search, ShieldCheck, Trash2, Upload, UploadCloud } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Input, Modal, PageHeader, Select } from "@/components/ui/primitives";
import { PdfViewer } from "@/components/documents/PdfViewer";
import { apiFetch, authenticatedHeaders, getApiBaseUrl } from "@/lib/api";
import { formatBytes, formatDateTime, formatStatusLabel } from "@/lib/format";
import type { BuyerProfile, DocumentItem, InvoiceSummary } from "@/types";
import "./library.css";

const types = ["INVOICE_PDF", "PURCHASE_ORDER", "GOODS_RECEIPT", "DELIVERY_PROOF", "QUALITY_CERTIFICATE", "SIGNED_INVOICE", "OTHER"];
const noEvidence = () => undefined;

function sendFile(path: string, method: string, body: FormData, onProgress: (value: number) => void) {
  return new Promise<DocumentItem>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, getApiBaseUrl() + path);
    xhr.responseType = "json";
    authenticatedHeaders().forEach((value, key) => xhr.setRequestHeader(key, value));
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onerror = () => reject(new Error("The upload connection failed."));
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve(xhr.response) : reject(new Error(
      typeof xhr.response?.detail === "string" ? xhr.response.detail : `Upload failed (${xhr.status}).`
    ));
    xhr.send(body);
  });
}

export default function DocumentLibraryPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [buyer, setBuyer] = useState("");
  const [category, setCategory] = useState("");
  const [selection, setSelection] = useState("");
  const [association, setAssociation] = useState("");
  const [kind, setKind] = useState("INVOICE_PDF");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [replace, setReplace] = useState<DocumentItem | null>(null);
  const [removing, setRemoving] = useState<DocumentItem | null>(null);
  const [statusText, setStatusText] = useState("");
  const { data: buyers } = useQuery({ queryKey: ["buyers-filter"], queryFn: () => apiFetch<BuyerProfile[]>("/api/v1/buyers") });
  const { data: invoices } = useQuery({ queryKey: ["invoices"], queryFn: () => apiFetch<InvoiceSummary[]>("/api/v1/invoices") });
  const { data: files = [], isLoading, error } = useQuery({
    queryKey: ["documents", buyer, category, search],
    queryFn: () => {
      const filter = new URLSearchParams();
      if (buyer) filter.set("buyer_id", buyer);
      if (category) filter.set("document_type", category);
      if (search.trim()) filter.set("search", search.trim());
      return apiFetch<DocumentItem[]>(`/api/v1/documents?${filter}`);
    },
  });
  const active = files.find((item) => item.id === selection) || files[0];
  function refresh(id: string) {
    for (const queryKey of [["documents"], ["invoice", id], ["invoice-field-review", id], ["activity"]]) void qc.invalidateQueries({ queryKey });
  }
  const upload = useMutation({
    mutationFn: async ({ source, target }: { source: File; target?: DocumentItem }) => {
      setProgress(0);
      const body = new FormData();
      body.set("file", source);
      if (target) return sendFile(`/api/v1/documents/${target.id}/content`, "PUT", body, setProgress);
      if (!association) throw new Error("Choose an invoice to attach this file to.");
      body.set("document_type", kind);
      return sendFile(`/api/v1/invoices/${association}/documents`, "POST", body, setProgress);
    },
    onSuccess: (stored, variables) => {
      refresh(stored.invoice_id); setSelection(stored.id); setReplace(null); setFile(null);
      setStatusText(variables.target ? "Document replaced." : "Document uploaded.");
    },
  });
  const remove = useMutation({
    mutationFn: (target: DocumentItem) => apiFetch(`/api/v1/documents/${target.id}`, { method: "DELETE" }),
    onSuccess: (_, target) => { refresh(target.invoice_id); setSelection(""); setRemoving(null); setStatusText("Document removed."); },
  });
  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (!upload.isPending) setFile(event.dataTransfer.files[0] || null);
  }

  return <AppShell>
    <PageHeader title="Document library" subtitle="Browse and verify the original files attached to invoice cases." actions={<a href="#attach" className="fp-action fp-action-primary"><Upload size={15} /> Attach evidence</a>} />
    <form id="attach" className="library-upload" onSubmit={(event) => { event.preventDefault(); if (file) upload.mutate({ source: file }); }}>
      <label className="library-drop" data-drag={dragging} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
        <UploadCloud size={21} /><span><b>{file?.name || "Drop a document or browse"}</b><small>PDF, JPEG, PNG or WebP</small></span>
        <input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(event) => setFile(event.target.files?.[0] || null)} disabled={upload.isPending} />
      </label>
      <Select aria-label="Attach to invoice" value={association} onChange={(event) => setAssociation(event.target.value)}>
        <option value="">Choose invoice</option>{invoices?.map((item) => <option key={item.id} value={item.id}>{item.invoice_number} · {item.buyer_name}</option>)}
      </Select>
      <Select aria-label="Document category" value={kind} onChange={(event) => setKind(event.target.value)}>{types.map((type) => <option value={type} key={type}>{formatStatusLabel(type)}</option>)}</Select>
      <button className="fp-action fp-action-primary" type="submit" disabled={!file || !association || upload.isPending}>{upload.isPending && !replace ? "Uploading…" : "Upload"}</button>
      {upload.isPending && !replace && <progress aria-label="Upload progress" max={100} value={progress} />}
    </form>
    {(statusText || error || (!replace && upload.error)) && <p className="library-notice" role={error || upload.error ? "alert" : "status"}>{error?.message || (!replace && upload.error?.message) || statusText}</p>}
    <div className="library-workspace">
      <section aria-label="Stored documents" className="library-files">
        <div className="library-filters">
          <label><Search size={15} /><Input aria-label="Search document names" placeholder="Find a document" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <Select aria-label="Filter documents by buyer" value={buyer} onChange={(event) => setBuyer(event.target.value)}><option value="">All buyers</option>{buyers?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select>
          <Select aria-label="Filter documents by category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{types.map((type) => <option value={type} key={type}>{formatStatusLabel(type)}</option>)}</Select>
        </div>
        {isLoading ? <p className="library-empty" role="status">Loading documents…</p> : files.length ? <ul className="library-list">
          {files.map((item) => <li key={item.id}><button aria-pressed={active?.id === item.id} onClick={() => setSelection(item.id)}>
            <span className="library-file-icon">{item.mime_type === "application/pdf" ? <FileText size={17} /> : <FileImage size={17} />}</span>
            <span><b>{item.file_name}</b><small>{item.invoice_number} · {formatStatusLabel(item.document_type)}</small></span>
            <small>{formatBytes(item.file_size)}</small>
          </button></li>)}
        </ul> : <p className="library-empty">No stored documents match these filters.</p>}
      </section>
      <section className="library-preview" aria-label="Selected document">
        {active ? <>
          <header><div><h2>{active.file_name}</h2><p>{formatBytes(active.file_size)} · {formatDateTime(active.created_at)}</p></div>
            <Link href={`/invoices/${active.invoice_id}`} className="fp-action">{active.invoice_number || "Invoice"} <ArrowUpRight size={13} /></Link>
          </header>
          <PdfViewer key={active.id + active.sha256_hash} document={active} target={undefined} onText={noEvidence} />
          <div className="library-integrity"><ShieldCheck size={16} /><details><summary>Stored SHA-256 fingerprint</summary><code>{active.sha256_hash}</code></details></div>
          <div className="library-actions"><button className="fp-action" onClick={() => { upload.reset(); setReplace(active); }}>Replace file</button><button className="fp-action" onClick={() => { remove.reset(); setRemoving(active); }}><Trash2 size={14} /> Remove</button></div>
        </> : <div className="library-empty"><FolderOpen size={28} /> Select a document to preview it.</div>}
      </section>
    </div>
    <Modal open={Boolean(replace)} onClose={() => { if (!upload.isPending) setReplace(null); }} title="Replace stored file">
      <form className="space-y-3" onSubmit={(event) => {
        event.preventDefault();
        const source = new FormData(event.currentTarget).get("file");
        if (replace && source instanceof File) upload.mutate({ source, target: replace });
      }}>
        <p className="text-sm">Choose a replacement for {replace?.file_name}.</p>
        <Input name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp" aria-label="Replacement file" />
        {upload.isPending && <progress aria-label="Replacement upload progress" max={100} value={progress} />}
        {upload.error && <p className="text-sm text-rose-500" role="alert">{upload.error.message}</p>}
        <button type="submit" disabled={upload.isPending} className="fp-action fp-action-primary">Replace document</button>
      </form>
    </Modal>
    <Modal open={Boolean(removing)} onClose={() => setRemoving(null)} title="Remove document?">
      <div className="space-y-3"><p className="text-sm">Remove {removing?.file_name} from invoice {removing?.invoice_number}?</p>
        {remove.error && <p role="alert" className="text-sm text-rose-500">{remove.error.message}</p>}
        <div className="flex gap-2"><button className="fp-action" onClick={() => setRemoving(null)}>Cancel</button>
          <button className="fp-action fp-action-primary" disabled={remove.isPending} onClick={() => { if (removing) remove.mutate(removing); }}>Remove document</button></div>
      </div>
    </Modal>
  </AppShell>;
}
