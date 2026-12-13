"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, CircleAlert, FileSearch, FileText, Flag, Link2, Pencil, Save, Upload } from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { DocumentItem, InvoiceDetail, ValidationRun } from "@/types";
import { StatusBadge } from "@/components/ui/primitives";
import { invoiceReviewFields, locateField, type PdfText, type ReviewField } from "./pdf-evidence";
import { PdfViewer } from "./PdfViewer";

type Decision = "accepted" | "review";
interface Review { decisions: Record<string, Decision>; revision: string }
interface Connector { fromX: number; fromY: number; toX: number; toY: number }

function Inspection({ invoice, file, setFile, latestRun, onUpload, onEdit }: {
  invoice: InvoiceDetail; file: DocumentItem | undefined; setFile: (value: string) => void;
  latestRun: ValidationRun | null; onUpload: () => void; onEdit: (field: ReviewField) => void;
}) {
  const qc = useQueryClient();
  const split = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(57);
  const [active, setActive] = useState("");
  const [sourceRequest, setSourceRequest] = useState(0);
  const [visiblePane, setVisiblePane] = useState<"document" | "fields">("document");
  const [text, setText] = useState<PdfText[] | null>(null);
  const [pending, setPending] = useState<Record<string, Decision>>({});
  const [connector, setConnector] = useState<Connector | null>(null);
  const path = `/api/v1/invoices/${invoice.id}/documents/${file?.id}/field-review`;
  const reviewKey = ["invoice-field-review", invoice.id, file?.id];
  const { data: review, error: loadError } = useQuery({
    queryKey: reviewKey, queryFn: () => apiFetch<Review>(path), enabled: Boolean(file),
  });
  const save = useMutation({
    mutationFn: () => apiFetch<Review>(path, { method: "PUT", body: JSON.stringify({ revision: review?.revision, decisions: pending }) }),
    onSuccess: (data) => {
      qc.setQueryData(reviewKey, data);
      setPending({});
      void qc.invalidateQueries({ queryKey: ["activity"] });
    },
    onError: () => { void qc.invalidateQueries({ queryKey: reviewKey }); },
  });
  const fields = useMemo(() => invoiceReviewFields(invoice), [invoice]);
  const locations = useMemo(() => new Map(fields.map((field) => [
    field.key, text && ["INVOICE_PDF", "SIGNED_INVOICE"].includes(file?.document_type || "") ? locateField(field, text) : undefined,
  ])), [fields, text, file?.document_type]);
  const selected = fields.find((field) => field.key === active);
  const target = locations.get(active);
  const decisions = { ...review?.decisions, ...pending };
  const accepted = fields.filter((field) => decisions[field.key] === "accepted").length;
  const marked = fields.filter((field) => decisions[field.key] === "review").length;
  const editable = !["SUBMITTED", "ACKNOWLEDGED", "PAID"].includes(invoice.status);

  useEffect(() => {
    const area = split.current;
    if (!area || !target) { setConnector(null); return; }
    let frame = 0;
    function measure() {
      if (!area) return;
      const source = area.querySelector("[data-pdf-evidence]");
      const destination = area.querySelector('[data-review-selected="true"]');
      const sourceViewport = area.querySelector(".pdf-viewport");
      const reviewViewport = area.querySelector(".review-fields");
      if (!source || !destination || !sourceViewport || !reviewViewport || !matchMedia("(min-width: 900px)").matches) {
        setConnector(null);
        return;
      }
      const a = area.getBoundingClientRect();
      const s = source.getBoundingClientRect();
      const d = destination.getBoundingClientRect();
      const v = sourceViewport.getBoundingClientRect();
      const panel = reviewViewport.getBoundingClientRect();
      const sy = (s.top + s.bottom) / 2;
      const dy = (d.top + d.bottom) / 2;
      setConnector(s.right > v.right || s.right < v.left || sy < v.top || sy > v.bottom || dy < panel.top || dy > panel.bottom ? null :
        { fromX: s.right - a.left, fromY: sy - a.top, toX: d.left - a.left, toY: dy - a.top });
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const resize = new ResizeObserver(schedule);
    const mutations = new MutationObserver(schedule);
    resize.observe(area);
    mutations.observe(area, { subtree: true, childList: true, attributeFilter: ["style", "data-review-selected"] });
    area.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      area.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [target]);

  function resize(event: PointerEvent<HTMLButtonElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const rect = split.current?.getBoundingClientRect();
    if (rect) setWidth(Math.round(Math.max(38, Math.min(65, (event.clientX - rect.left) / rect.width * 100))));
  }

  return <>
    <div className="inspect-pane-switch fp-segments" aria-label="Document review panels">
      <button type="button" aria-pressed={visiblePane === "document"} onClick={() => setVisiblePane("document")}><FileText size={15} /> Document</button>
      <button type="button" aria-pressed={visiblePane === "fields"} onClick={() => setVisiblePane("fields")}><FileSearch size={15} /> Review fields</button>
    </div>
    <div className="inspect-workspace" ref={split} data-pane={visiblePane} style={{ "--document-width": `${width}%` } as CSSProperties}>
      <section className="inspect-preview" aria-label="Invoice document viewer">
        <div className="inspect-panel-title">
          <span className="inspect-title-icon"><FileText size={16} /></span>
          <div><h2>Source document</h2><p>{file ? file.file_name : "Upload the original invoice to inspect its fields."}</p></div>
          {invoice.documents.length > 0 && <select aria-label="Source document" value={file?.id || ""} onChange={(event) => setFile(event.target.value)}>
            {invoice.documents.map((doc, index) => <option key={doc.id} value={doc.id}>{index + 1}. {doc.file_name}</option>)}
          </select>}
        </div>
        {file ? <PdfViewer document={file} target={target} sourceRequest={sourceRequest} onText={setText} /> : (
          <div className="inspect-no-file">
            <FileSearch size={34} strokeWidth={1.25} />
            <strong>Source document needed</strong>
            <p>Attach the invoice PDF to compare the original document with the recorded fields.</p>
            <button className="fp-action" onClick={onUpload}><Upload size={14} /> Attach document</button>
          </div>
        )}
      </section>

      <button className="inspect-splitter" type="button" aria-label="Resize document viewer" title="Drag to resize, or use arrow keys"
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={resize}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            setWidth((value) => Math.max(38, Math.min(65, value + (event.key === "ArrowLeft" ? -3 : 3))));
          }
        }}
      ><span /></button>

      <section className="inspect-review" aria-label="Recorded invoice fields">
        <div className="inspect-panel-title">
          <span className="inspect-title-icon"><FileSearch size={16} /></span>
          <div><h2>Field inspection</h2><p>{text === null && file ? "Reading document text…" : `${[...locations.values()].filter(Boolean).length} fields matched to PDF text`}</p></div>
        </div>
        <div className="review-fields">
          {fields.map((field) => {
            const location = locations.get(field.key);
            const decision = decisions[field.key];
            return <button type="button" key={field.key} className="review-row" data-review-selected={active === field.key}
              onClick={() => setActive(field.key)} aria-pressed={active === field.key}>
              <span className="review-field-name"><strong>{field.label}</strong><small>{field.value}</small></span>
              <span className="review-state" data-state={decision || (location ? "matched" : "unlinked")}>
                {decision === "accepted" ? <Check size={13} /> : decision === "review" ? <Flag size={12} /> : location ? <Link2 size={13} /> : <CircleAlert size={12} />}
                <span>{decision === "accepted" ? "Accepted" : decision === "review" ? "Review" : location ? `Page ${location.page}` : "No match"}</span>
              </span>
              <ChevronRight size={12} />
            </button>;
          })}
        </div>
        {selected && <div className="review-actions">
          <p>{target ? `Source located on page ${target.page}` : "No unique source text found for this field"}</p>
          <div>
            {!!target && <button className="fp-action" type="button" onClick={() => {
              setVisiblePane("document");
              setSourceRequest((count) => count + 1);
              if (window.matchMedia("(max-width: 899px)").matches) {
                window.requestAnimationFrame(() => split.current?.scrollIntoView({ block: "start" }));
              }
            }}><Link2 size={13} /> View source</button>}
            {editable && selected.editable && <button className="fp-action" type="button" onClick={() => onEdit(selected)}><Pencil size={13} /> Edit</button>}
            <button className="fp-action" disabled={!review || save.isPending} type="button" onClick={() => setPending({ ...pending, [selected.key]: "review" })}><Flag size={13} /> Mark for review</button>
            <button className="fp-action" disabled={!review || save.isPending} type="button" onClick={() => setPending({ ...pending, [selected.key]: "accepted" })}><Check size={13} /> Accept</button>
          </div>
        </div>}
      </section>

      {connector && <svg className="inspect-connector" aria-hidden="true">
        <path d={`M ${connector.fromX} ${connector.fromY} C ${(connector.fromX + connector.toX) / 2} ${connector.fromY}, ${(connector.fromX + connector.toX) / 2} ${connector.toY}, ${connector.toX} ${connector.toY}`} />
        <circle cx={connector.fromX} cy={connector.fromY} r="3" />
        <circle cx={connector.toX} cy={connector.toY} r="3" />
      </svg>}
    </div>

    <div className="review-footer">
      <div><span><b>{accepted + marked}/{fields.length}</b> checked</span><span><b>{marked}</b> marked for review</span><span><b>{accepted}</b> accepted</span>
        <StatusBadge status={latestRun?.overall_status || invoice.status} /></div>
      <button className="fp-action fp-action-primary" disabled={!review || !Object.keys(pending).length || save.isPending} onClick={() => save.mutate()}><Save size={14} /> {save.isPending ? "Saving…" : "Save review"}</button>
      {(save.error || loadError) && <p role="alert">{(save.error || loadError)?.message}</p>}
      {save.isSuccess && !Object.keys(pending).length && <p role="status">Review saved.</p>}
    </div>
  </>;
}

export function InvoiceInspection({ invoice, latestRun, onUpload, onEdit }: {
  invoice: InvoiceDetail; latestRun: ValidationRun | null;
  onUpload: () => void; onEdit: (field: ReviewField) => void;
}) {
  const [selected, setSelected] = useState("");
  const file = invoice.documents.find(({ id }) => id === selected) ||
    invoice.documents.find(({ document_type }) => document_type === "INVOICE_PDF") || invoice.documents[0];
  return <Inspection key={`${invoice.id}/${file?.id || ""}/${file?.sha256_hash || ""}`} invoice={invoice} file={file} setFile={setSelected} latestRun={latestRun} onUpload={onUpload} onEdit={onEdit} />;
}
