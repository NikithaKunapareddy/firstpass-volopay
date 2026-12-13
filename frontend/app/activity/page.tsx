"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Activity, ArrowDown, ArrowUpRight, Building2, CheckCircle2, ClipboardList, FileText, KeyRound, Search, Upload } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Input, PageHeader, Select } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDate, formatDateTime, formatStatusLabel, parseTimestamp } from "@/lib/format";
import type { ActivityEvent } from "@/types";
import "./audit.css";

const categories = [["", "All events"], ["INVOICE", "Invoices"], ["BUYER", "Buyers"], ["PURCHASE_ORDER", "Purchase orders"], ["FINDING", "Exceptions"], ["MCP_TOOL", "MCP calls"], ["MCP_KEY", "MCP keys"]] as const;
const readable = (value: string) => formatStatusLabel(value).toLowerCase().replace(/^./, (letter) => letter.toUpperCase());

function icon(event: ActivityEvent) {
  if (event.action.includes("VALIDATION")) return CheckCircle2;
  if (event.action.includes("DOCUMENT")) return Upload;
  if (event.entity_type.startsWith("MCP")) return KeyRound;
  if (event.entity_type === "PURCHASE_ORDER") return ClipboardList;
  if (event.entity_type === "BUYER") return Building2;
  if (event.entity_type === "INVOICE") return FileText;
  return Activity;
}

function destination(event: ActivityEvent) {
  switch (event.entity_type) {
    case "INVOICE": return `/invoices/${event.entity_id}`;
    case "PURCHASE_ORDER": return `/purchase-orders/${event.entity_id}`;
    case "BUYER": return `/buyers/${event.entity_id}`;
    case "FINDING": return typeof event.metadata_json?.invoice_id === "string" ? `/invoices/${event.metadata_json.invoice_id}#findings` : "/exceptions";
    case "MCP_KEY":
    case "MCP_TOOL": return "/settings/mcp";
  }
}

export default function ActivityAuditPage() {
  const [category, setCategory] = useState("");
  const [term, setTerm] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [expanded, setExpanded] = useState("");
  const [limit, setLimit] = useState(75);
  const reduce = useReducedMotion();
  const query = useQuery({
    queryKey: ["activity", "timeline"],
    queryFn: () => apiFetch<ActivityEvent[]>("/api/v1/activity?limit=500"),
  });
  const events = query.data || [];
  const actors = Array.from(new Set(events.map((item) => item.actor_label || "System"))).sort();
  const localDay = (value: string) => parseTimestamp(value).toLocaleDateString("sv-SE");
  const filtered = events.filter((event) => (!category || event.entity_type === category) &&
    (!actor || (event.actor_label || "System") === actor) && (!from || localDay(event.created_at) >= from) &&
    (!to || localDay(event.created_at) <= to) && `${event.action} ${event.description} ${event.actor_label || ""}`.toLowerCase().includes(term.trim().toLowerCase()));
  const byDay = new Map<string, ActivityEvent[]>();
  for (const event of filtered.slice(0, limit)) {
    const day = localDay(event.created_at);
    byDay.set(day, [...(byDay.get(day) || []), event]);
  }
  const selected = events.find(({ id }) => id === expanded);

  return <AppShell>
    <PageHeader title="Activity audit" subtitle="Trace changes to invoices, buyer policies, and integrations." />
    <div className="audit-filters">
      <label className="audit-search">Search events<span><Search size={15} /><Input value={term} onChange={(event) => { setTerm(event.target.value); setLimit(75); }} placeholder="Action, actor or reference" /></span></label>
      <label>Actor<Select value={actor} onChange={(event) => { setActor(event.target.value); setLimit(75); }}><option value="">All actors</option>{actors.map((name) => <option key={name}>{name}</option>)}</Select></label>
      <label>From<Input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setLimit(75); }} /></label>
      <label>To<Input type="date" value={to} onChange={(event) => { setTo(event.target.value); setLimit(75); }} /></label>
    </div>
    <nav className="audit-categories fp-segments" aria-label="Event categories">
      {categories.map(([id, label]) => <button type="button" key={id} aria-pressed={category === id} onClick={() => { setCategory(id); setLimit(75); }}>{label}</button>)}
    </nav>
    <div className="audit-layout">
      <div className="audit-feed">
        <p className="audit-count" aria-live="polite">{query.isLoading ? "Loading activity…" : `${filtered.length} matching events${events.length === 500 ? " in the latest 500" : ""}`}</p>
        {query.error && <p className="audit-count" role="alert">{query.error.message}</p>}
        {[...byDay.entries()].map(([day, items]) => <section key={day}>
          <h2>{formatDate(day + "T12:00:00")}</h2>
          <motion.ol initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }}>
            {items.map((event) => {
              const Icon = icon(event);
              return <li key={event.id}><span className="audit-icon" data-kind={event.entity_type}><Icon size={15} /></span>
                <button className="audit-event" aria-expanded={expanded === event.id} onClick={() => setExpanded(expanded === event.id ? "" : event.id)}>
                  <span><b>{readable(event.action)}</b><small>{event.description}</small></span>
                  <span><time>{parseTimestamp(event.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</time><small>{event.actor_label || "System"}</small></span>
                </button>
                <AnimatePresence>{expanded === event.id && <motion.div className="audit-inline" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><EventDetail event={event} /></motion.div>}</AnimatePresence>
              </li>;
            })}
          </motion.ol>
        </section>)}
        {filtered.length > limit && <button className="fp-action" onClick={() => setLimit((count) => count + 75)}><ArrowDown size={14} /> Show more events</button>}
      </div>
      <aside className="audit-context" aria-label="Audit event detail">{selected ? <EventDetail event={selected} /> : <p>Select a timeline event to inspect its actor, entity, and recorded changes.</p>}</aside>
    </div>
  </AppShell>;
}

function EventDetail({ event }: { event: ActivityEvent }) {
  const href = destination(event);
  return <div className="audit-detail"><h3>{readable(event.action)}</h3><p>{event.description}</p>
    <dl><div><dt>Actor</dt><dd>{event.actor_label || "System"}</dd></div><div><dt>Occurred</dt><dd>{formatDateTime(event.created_at)}</dd></div><div><dt>Entity</dt><dd>{readable(event.entity_type)}</dd></div></dl>
    {href && <Link className="fp-action" href={href}>Open related record <ArrowUpRight size={14} /></Link>}
    {event.metadata_json && <details open><summary>Event data</summary><pre>{JSON.stringify(event.metadata_json, null, 2)}</pre></details>}
  </div>;
}
