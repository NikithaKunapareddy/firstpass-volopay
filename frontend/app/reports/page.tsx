"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useReducedMotion } from "framer-motion";
import { ArrowUpRight, Download, Printer } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppShell } from "@/components/layout/AppShell";
import { Input, PageHeader, Select } from "@/components/ui/primitives";
import { apiFetch, downloadProtectedFile } from "@/lib/api";
import { formatCurrency, formatStatusLabel } from "@/lib/format";
import type { BuyerProfile } from "@/types";
import "./analytics.css";

const colors = ["#548bff", "#43d4e9", "#51ccaa", "#f3889d", "#e7ba6a"];
const ticks = { fill: "var(--fp-faint)", fontSize: 10 };
const tooltipStyle = { background: "var(--fp-surface)", border: "1px solid var(--fp-line)", borderRadius: 8, color: "var(--fp-text)", fontSize: 11 };
const exports = {
  outstanding: { title: "Outstanding invoices", columns: ["invoice_number", "buyer_name", "due_date", "currency", "total_amount", "status"] },
  exceptions: { title: "Exceptions", columns: ["invoice_number", "buyer_name", "severity", "category", "title", "status"] },
  "buyer-summary": { title: "Buyer summary", columns: ["buyer_name", "currency", "total_invoices", "blocked_count", "ready_count", "total_value"] },
  "validation-history": { title: "Validation history", columns: ["invoice_number", "buyer_name", "run_number", "overall_status", "passed_checks", "failed_checks"] },
};
type ExportTab = keyof typeof exports;

interface Analytics {
  currency: string; currencies: string[];
  exposure: { invoiced: string; paid: string; open: string; blocked: string };
  months: { month: string; count: number; value: string; blocked: string; outstanding: string; runs: number; failures: number; processing_hours: number | null }[];
  buyers: { id: string; name: string; count: number; value: string; blocked: string; outstanding: string }[];
  payment_age: { name: string; value: string }[];
  exception_age: { name: string; count: number }[];
}

function ChartPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <section className="analysis-panel"><header><h2>{title}</h2><p>{description}</p></header><div className="analysis-chart" role="img" aria-label={title}>{children}</div></section>;
}

export default function AnalyticsPage() {
  const animate = !useReducedMotion();
  const [buyer, setBuyer] = useState("");
  const [currency, setCurrency] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [tab, setTab] = useState<ExportTab>("outstanding");
  const [exportError, setExportError] = useState("");
  const { data: buyers } = useQuery({ queryKey: ["buyers-filter"], queryFn: () => apiFetch<BuyerProfile[]>("/api/v1/buyers") });
  const valid = !start || !end || start <= end;
  const analytics = useQuery({
    queryKey: ["financial-analytics", buyer, currency, start, end],
    queryFn: () => {
      const params = new URLSearchParams();
      if (buyer) params.set("buyer_id", buyer);
      if (currency) params.set("currency", currency);
      if (start) params.set("date_from", start);
      if (end) params.set("date_to", end);
      return apiFetch<Analytics>(`/api/v1/reports/analytics?${params}`);
    },
    enabled: valid,
  });
  const report = useQuery({ queryKey: ["report", tab], queryFn: () => apiFetch<{ items: Record<string, unknown>[] }>(`/api/v1/reports/${tab}`) });
  const data = analytics.data;
  const money = (value: number | string) => formatCurrency(value, data?.currency || currency || "INR");
  const monthly = (data?.months || []).map((item) => ({
    ...item, value: Number(item.value), outstanding: Number(item.outstanding),
    failureRate: item.runs ? item.failures * 100 / item.runs : null,
  }));
  const exposure = data?.exposure;
  const waterfall = exposure ? [
    { name: "Invoiced", base: 0, value: Number(exposure.invoiced) },
    { name: "Paid", base: Number(exposure.open) + Number(exposure.blocked), value: Number(exposure.paid) },
    { name: "Other open", base: Number(exposure.blocked), value: Number(exposure.open) },
    { name: "Blocked", base: 0, value: Number(exposure.blocked) },
  ] : [];
  const bucket = data?.payment_age.map((item) => ({ ...item, value: Number(item.value) })) || [];
  const outstanding = bucket.reduce((amount, item) => amount + item.value, 0);
  function exportTrend() {
    const fields = ["month", "count", "value", "outstanding", "blocked", "runs", "failures", "processing_hours"] as const;
    const content = [fields.join(","), ...monthly.map((item) => fields.map((key) => item[key] ?? "").join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `firstpass-trends-${data?.currency}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  return <AppShell>
    <PageHeader title="Financial analytics" subtitle="Explore invoice exposure, buyer performance, and validation outcomes."
      actions={<><button className="fp-action" onClick={() => window.print()}><Printer size={15} /> Print</button><button className="fp-action fp-action-primary" disabled={!monthly.length} onClick={exportTrend}><Download size={15} /> Export filtered trends</button></>} />
    <div className="analysis-filters">
      <label>Buyer<Select aria-label="Analytics buyer" value={buyer} onChange={(event) => setBuyer(event.target.value)}><option value="">All buyers</option>{buyers?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
      <label>Currency<Select aria-label="Analytics currency" value={data?.currency || currency} onChange={(event) => setCurrency(event.target.value)}>{(data?.currencies || [currency || "INR"]).map((code) => <option key={code}>{code}</option>)}</Select></label>
      <label>Invoice date from<Input type="date" value={start} onChange={(event) => setStart(event.target.value)} /></label>
      <label>Invoice date to<Input type="date" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
    </div>
    {!valid && <p className="analysis-empty" role="alert">Start date must precede the end date.</p>}
    {analytics.error && <p className="analysis-empty" role="alert">{analytics.error.message}</p>}
    {valid && (data ? <>
      <div className="analysis-headline">
        <div><span>Invoiced value</span><b>{money(exposure!.invoiced)}</b></div>
        <div><span>Outstanding exposure</span><b>{money(Number(exposure!.open) + Number(exposure!.blocked))}</b></div>
        <div><span>Blocked exposure</span><b>{money(exposure!.blocked)}</b></div>
      </div>
      <div className="analysis-grid">
        <ChartPanel title="Monthly invoice trends" description="Invoiced and outstanding amounts by invoice month">
          {monthly.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={monthly} margin={{ left: 8, right: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--fp-chart-grid)" strokeDasharray="3 4" /><XAxis dataKey="month" tick={ticks} tickLine={false} /><YAxis tick={ticks} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => money(value)} />
            <Area dataKey="value" name="Invoiced" type="monotone" fill={colors[0]} stroke={colors[0]} fillOpacity={.24} dot={monthly.length === 1} isAnimationActive={animate} />
            <Area dataKey="outstanding" name="Outstanding" type="monotone" fill={colors[1]} stroke={colors[1]} fillOpacity={.12} dot={monthly.length === 1} isAnimationActive={animate} />
          </AreaChart></ResponsiveContainer> : <p className="analysis-empty">No activity in this period.</p>}
        </ChartPanel>
        <ChartPanel title="Exposure waterfall" description="Invoiced amount reconciled to blocked exposure">
          <ResponsiveContainer width="100%" height="100%"><BarChart data={waterfall} margin={{ right: 4 }}>
            <CartesianGrid vertical={false} stroke="var(--fp-chart-grid)" strokeDasharray="3 4" /><XAxis dataKey="name" tick={ticks} tickLine={false} /><YAxis tick={ticks} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} formatter={(value: number, name: string) => name === "base" ? [null, null] : [money(value), "Amount"]} />
            <Bar dataKey="base" stackId="exposure" fill="transparent" tooltipType="none" isAnimationActive={false} />
            <Bar dataKey="value" stackId="exposure" radius={[3,3,0,0]} isAnimationActive={animate}>{waterfall.map((item, index) => <Cell key={item.name} fill={colors[index]} />)}</Bar>
          </BarChart></ResponsiveContainer>
        </ChartPanel>
        <ChartPanel title="Payment ageing" description="Unpaid invoice amounts by due date">
          {outstanding ? <>
            <ResponsiveContainer width="100%" height="78%"><PieChart><Pie data={bucket.filter((item) => item.value)} dataKey="value" nameKey="name" innerRadius="60%" outerRadius="90%" stroke="none" isAnimationActive={animate}>
              {bucket.filter((item) => item.value).map((item) => <Cell key={item.name} fill={colors[bucket.indexOf(item)]} />)}
            </Pie><Tooltip contentStyle={tooltipStyle} formatter={(value: number) => money(value)} /></PieChart></ResponsiveContainer>
            <div className="analysis-legend">{bucket.filter((item) => item.value).map((item) => <span key={item.name}><i style={{ background: colors[bucket.indexOf(item)] }} />{item.name}</span>)}</div>
          </> : <p className="analysis-empty">No outstanding balance.</p>}
        </ChartPanel>
        <ChartPanel title="Exception ageing" description="Open findings from the latest validation">
          <ResponsiveContainer width="100%" height="100%"><BarChart data={data.exception_age} layout="vertical" margin={{ right: 10 }}>
            <CartesianGrid horizontal={false} stroke="var(--fp-chart-grid)" strokeDasharray="3 4" /><XAxis type="number" allowDecimals={false} tick={ticks} /><YAxis type="category" dataKey="name" tick={ticks} width={75} />
            <Tooltip contentStyle={tooltipStyle} /><Bar dataKey="count" name="Findings" fill={colors[3]} radius={[0,4,4,0]} maxBarSize={18} isAnimationActive={animate} />
          </BarChart></ResponsiveContainer>
        </ChartPanel>
        <ChartPanel title="Processing time" description="Hours between invoice creation and submission">
          {monthly.some((item) => item.processing_hours !== null) ? <ResponsiveContainer width="100%" height="100%"><LineChart data={monthly}>
            <CartesianGrid vertical={false} stroke="var(--fp-chart-grid)" strokeDasharray="3 4" /><XAxis dataKey="month" tick={ticks} /><YAxis tick={ticks} />
            <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => `${value.toFixed(1)} h`} /><Line type="monotone" dataKey="processing_hours" name="Average" stroke={colors[2]} strokeWidth={2} isAnimationActive={animate} />
          </LineChart></ResponsiveContainer> : <p className="analysis-empty">No recorded submission times for these invoices.</p>}
        </ChartPanel>
        <ChartPanel title="Validation failure rate" description="Share of runs that returned blocked, by invoice month">
          {monthly.some((item) => item.runs) ? <ResponsiveContainer width="100%" height="100%"><LineChart data={monthly}>
            <CartesianGrid vertical={false} stroke="var(--fp-chart-grid)" strokeDasharray="3 4" /><XAxis dataKey="month" tick={ticks} /><YAxis domain={[0,100]} tickFormatter={(value) => `${value}%`} tick={ticks} />
            <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => `${value.toFixed(1)}%`} /><Line dataKey="failureRate" name="Blocked rate" stroke={colors[4]} strokeWidth={2} isAnimationActive={animate} />
          </LineChart></ResponsiveContainer> : <p className="analysis-empty">No validation runs for these invoices.</p>}
        </ChartPanel>
      </div>
      <section className="analysis-buyers"><h2>Buyer performance</h2>
        {data.buyers.length ? [...data.buyers].sort((a, b) => Number(b.value) - Number(a.value)).map((item) => <div key={item.id}>
          <Link href={`/buyers/${item.id}`}>{item.name} <ArrowUpRight size={13} /></Link><span>{item.count} invoices</span><b>{money(item.value)}</b><span>{money(item.blocked)} blocked</span>
        </div>) : <p className="analysis-empty">No buyers in this selection.</p>}
      </section>
    </> : !analytics.error && <div className="dash-skeleton animate-pulse" role="status" aria-label="Loading financial analytics" />)}
    <section className="analysis-reports">
      <div className="analysis-report-heading"><div><h2>Workspace reports</h2><p>Complete workspace exports</p></div>
        <Select aria-label="Workspace report" value={tab} onChange={(event) => setTab(event.target.value as ExportTab)}>{Object.entries(exports).map(([id, report]) => <option value={id} key={id}>{report.title}</option>)}</Select>
        <button className="fp-action" onClick={() => { setExportError(""); void downloadProtectedFile(`/api/v1/reports/${tab}?format=csv`, `firstpass-${tab}.csv`).catch((cause: Error) => setExportError(cause.message)); }}><Download size={14} /> Export report</button>
      </div>
      {(report.error || exportError) && <p role="alert" className="analysis-empty">{report.error?.message || exportError}</p>}
      {report.data?.items.length ? <div className="analysis-report-table"><table className="fp-adaptive-table" role="table" aria-label={exports[tab].title}><thead role="rowgroup"><tr role="row">{exports[tab].columns.map((col) => <th key={col} scope="col" role="columnheader">{formatStatusLabel(col)}</th>)}</tr></thead><tbody role="rowgroup">
        {report.data.items.slice(0,12).map((item, index) => <tr key={String(item.id || item.finding_id || index)} role="row">{exports[tab].columns.map((col) => <td key={col} role="cell"><span className="fp-mobile-table-label">{formatStatusLabel(col)}</span>{col === "invoice_number" && item.invoice_id ? <Link href={`/invoices/${item.invoice_id}`}>{String(item[col])}</Link> : String(item[col] ?? "—")}</td>)}</tr>)}
      </tbody></table></div> : <p className="analysis-empty">{report.isLoading ? "Loading report…" : "No report rows."}</p>}
    </section>
  </AppShell>;
}
