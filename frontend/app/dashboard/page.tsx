"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity, ArrowDownLeft, ArrowRight, ArrowUpRight, CalendarDays, CircleCheck,
  FileText, LayoutGrid, Plus, RefreshCw, ShieldAlert, Wallet,
} from "lucide-react";
import {
  Area, AreaChart, Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { AppShell } from "@/components/layout/AppShell";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCurrency, formatDateTime } from "@/lib/format";
import type { ActivityEvent, DashboardSummary } from "@/types";

type Month = DashboardSummary["monthly_trend"][number];
const BLUE = "#558aff";
const CYAN = "#43d4e9";
const GREEN = "#3ec7a3";
const RED = "#f37e96";
const statusGroups = [
  { name: "Draft", keys: ["DRAFT"], color: "#8192b0" },
  { name: "Blocked", keys: ["BLOCKED", "DISPUTED"], color: RED },
  { name: "Review", keys: ["NEEDS_REVIEW"], color: "#e9b563" },
  { name: "Ready", keys: ["READY_FOR_SUBMISSION"], color: GREEN },
  { name: "Submitted", keys: ["SUBMITTED", "ACKNOWLEDGED"], color: BLUE },
  { name: "Paid", keys: ["PAID"], color: CYAN },
];
const periods = [
  { label: "3M", months: 3 }, { label: "6M", months: 6 },
  { label: "1Y", months: 12 }, { label: "All", months: 0 },
];

function monthLabel(month: string) {
  return new Date(month + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
}

function compactMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency", currency, notation: "compact", maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return value.toLocaleString("en-IN");
  }
}

function SeriesChart({ data, currency, volume = false, animate }: {
  data: Month[]; currency: string; volume?: boolean; animate: boolean;
}) {
  const fillId = useId();
  const Chart = volume ? ComposedChart : AreaChart;
  return (
    <div className={volume ? "dash-chart dash-chart-small" : "dash-chart"} role="img" aria-label={volume ? "Monthly invoices and invoice value" : "Invoice value and payments received by month"}>
      {data.length ? <ResponsiveContainer width="100%" height="100%">
        <Chart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={BLUE} stopOpacity={0.32} />
              <stop offset="100%" stopColor={BLUE} stopOpacity={0.015} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--fp-chart-grid)" strokeDasharray="3 5" />
          <XAxis dataKey="month" tickFormatter={monthLabel} axisLine={false} tickLine={false} tickMargin={10} tick={{ fill: "var(--fp-faint)", fontSize: 10 }} />
          <YAxis yAxisId="money" orientation={volume ? "right" : "left"} width={58} axisLine={false} tickLine={false} tickFormatter={(value) => compactMoney(value, currency)} tick={{ fill: "var(--fp-faint)", fontSize: 10 }} />
          {volume && <YAxis yAxisId="count" width={23} allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "var(--fp-faint)", fontSize: 10 }} />}
          <Tooltip labelFormatter={monthLabel} formatter={(value: number, name: string) => name === "Invoices" ? [value, name] : [formatCurrency(value, currency), name]} cursor={{ stroke: "var(--fp-faint)", strokeDasharray: "4 4", fill: "transparent" }} contentStyle={{ background: "var(--fp-surface)", border: "1px solid var(--fp-line)", borderRadius: 9, color: "var(--fp-text)", fontSize: 11 }} />
          {volume && <Bar yAxisId="count" dataKey="count" name="Invoices" fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={animate} />}
          {volume && <Line yAxisId="money" type="monotone" dataKey="value" name="Invoice value" stroke={CYAN} strokeWidth={2} dot={{ r: 3, fill: CYAN, strokeWidth: 0 }} isAnimationActive={animate} />}
          {!volume && <Area yAxisId="money" type="monotone" dataKey="value" name="Invoice value" stroke={BLUE} strokeWidth={2.7} fill={`url(#${fillId})`} dot={data.length === 1} isAnimationActive={animate} animationDuration={900} />}
          {!volume && <Area yAxisId="money" type="monotone" dataKey="paid" name="Payments received" stroke={CYAN} strokeWidth={2} fill="none" dot={data.length === 1} isAnimationActive={animate} animationDuration={1000} />}
        </Chart>
      </ResponsiveContainer> : <div className="dash-empty">No invoice activity in this period.</div>}
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const reduce = useReducedMotion();
  const [selectedCurrency, setCurrency] = useState("");
  const [period, setPeriod] = useState(6);
  const summary = useQuery({
    queryKey: ["dashboard-summary", selectedCurrency],
    queryFn: () => apiFetch<DashboardSummary>(`/api/v1/dashboard/summary${selectedCurrency ? `?currency=${encodeURIComponent(selectedCurrency)}` : ""}`),
    enabled: Boolean(user),
  });
  const exceptions = useQuery({
    queryKey: ["dashboard-analytics"],
    queryFn: () => apiFetch<{ exception_breakdown: { category: string; count: number }[] }>("/api/v1/dashboard/analytics"),
    enabled: Boolean(user),
  });
  const activity = useQuery({
    queryKey: ["dashboard-recent-activity"],
    queryFn: () => apiFetch<ActivityEvent[]>("/api/v1/dashboard/recent-activity?limit=4"),
    enabled: Boolean(user),
  });
  const info = summary.data;
  const currency = info?.currency || selectedCurrency || "INR";
  const history = info?.monthly_trend ?? [];
  const now = new Date();
  const cutoff = new Date(now.getFullYear(), now.getMonth() - period + 1, 1);
  const firstMonth = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}`;
  const trend = period ? history.filter(({ month }) => month >= firstMonth) : history;
  const total = info?.value_by_status.reduce((amount, item) => amount + item.value, 0) ?? 0;
  const statusAmount = (status: string) => info?.value_by_status.find((item) => item.status === status)?.value ?? 0;
  const kpis = [
    { label: "Total invoice value", value: total, hint: "All invoice statuses", icon: Wallet, key: "value" as const, color: BLUE },
    { label: "Outstanding receivables", value: Number(info?.outstanding_value ?? 0), hint: "Unpaid invoice value", icon: ArrowDownLeft, key: "outstanding" as const, color: CYAN },
    { label: "Blocked exposure", value: statusAmount("BLOCKED"), hint: "Open validation blockers", icon: ShieldAlert, key: "blocked" as const, color: RED },
    { label: "Ready for submission", value: statusAmount("READY_FOR_SUBMISSION"), hint: "Validated invoice value", icon: CircleCheck, key: "ready" as const, color: GREEN },
  ];
  const statuses = statusGroups.map((group) => ({
    ...group,
    count: info?.status_distribution.reduce((count, item) => count + (group.keys.includes(item.status) ? item.count : 0), 0) ?? 0,
  }));
  const categories = exceptions.data?.exception_breakdown || [];
  const maxCount = Math.max(1, ...categories.map(({ count }) => count));

  return (
    <AppShell>
      <div className="dash">
        <header className="dash-heading">
          <div>
            <span className="dash-context"><LayoutGrid size={13} /> Command center</span>
            <h1>Financial overview</h1>
            <p>Welcome back{user?.full_name ? `, ${user.full_name.trim().split(/\s+/)[0]}` : ""}. Here’s what’s happening across your invoices.</p>
          </div>
          <div className="dash-heading-actions">
            <button type="button" className="fp-action" disabled={summary.isFetching} onClick={() => { void summary.refetch(); void exceptions.refetch(); void activity.refetch(); }}><RefreshCw size={14} className={summary.isFetching ? "animate-spin" : ""} /> <span>Refresh</span></button>
            <Link href="/invoices/new" className="fp-action fp-action-primary"><Plus size={16} /> New invoice</Link>
          </div>
        </header>
        <div className="dash-meta">
          <span title={user?.workspace_name}><span className="dash-live" /> {user?.workspace_name}</span>
          <span><CalendarDays size={13} /> {now.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
          <span>{summary.dataUpdatedAt ? `Synced at ${new Date(summary.dataUpdatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}` : "Syncing workspace"}</span>
          {info && <label className="dash-currency">Currency <select aria-label="Reporting currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>{info.currencies.map((code) => <option key={code}>{code}</option>)}</select></label>}
        </div>

        {summary.isError ? <div role="alert" className="dash-empty">The overview could not be loaded. Use Refresh to retry.</div> : !info ? (
          <div role="status" aria-label="Loading overview" className="dash-skeleton animate-pulse" />
        ) : <>
          <section className="dash-kpis" aria-label="Financial key metrics">
            {kpis.map(({ label, value, hint, icon: Icon, key, color }, index) => (
              <motion.article key={key} className="dash-kpi" style={{ "--kpi-color": color } as React.CSSProperties} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * .045 }}>
                <div className="dash-kpi-label"><span className="dash-kpi-icon"><Icon size={15} /></span>{label}</div>
                <strong title={formatCurrency(value, currency)}><AnimatedCounter value={value} formatter={(amount) => compactMoney(amount, currency)} /></strong>
                <div className="dash-kpi-foot"><span>{hint}</span>
                  {history.length > 1 && <div className="dash-spark" aria-label={`${label} by invoice month`}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={history.slice(-12)} margin={{ top: 2, right: 0, bottom: 1, left: 0 }}>
                        <Area type="monotone" dataKey={key} stroke={color} fill={color} fillOpacity={0.12} strokeWidth={1.8} isAnimationActive={!reduce} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>}
                </div>
              </motion.article>
            ))}
          </section>
          <div className="dash-primary">
            <section className="dash-panel">
              <div className="dash-panel-heading">
                <div><h2>Invoice value and payments</h2><p>Invoices by issue date and payments by recorded receipt date</p></div>
                <div className="fp-segments" aria-label="Chart time range">
                  {periods.map(({ label, months }) => <button key={label} aria-pressed={period === months} onClick={() => setPeriod(months)}>{label}</button>)}
                </div>
              </div>
              <div className="dash-legend"><span><i style={{ background: BLUE }} /> Invoice value</span><span><i style={{ background: CYAN }} /> Payments received</span></div>
              <SeriesChart data={trend} currency={currency} animate={!reduce} />
            </section>
            <section className="dash-panel dash-status">
              <div className="dash-panel-heading"><div><h2>Invoice status</h2><p>All invoices in this workspace</p></div><Link className="fp-icon" href="/invoices" aria-label="Open invoices"><ArrowUpRight size={17} /></Link></div>
              <div className="dash-donut" role="img" aria-label={statuses.map((item) => `${item.name} ${item.count}`).join(", ")}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={info.total_invoices ? statuses.filter(({ count }) => count > 0) : [{ name: "No invoices", count: 1, color: "var(--fp-line)" }]} dataKey="count" nameKey="name" innerRadius="74%" outerRadius="94%" paddingAngle={3} stroke="none" startAngle={90} endAngle={-270} isAnimationActive={!reduce}>
                      {(info.total_invoices ? statuses.filter(({ count }) => count > 0) : [{ name: "No invoices", color: "var(--fp-line)" }]).map(({ name, color }) => <Cell key={name} fill={color} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="dash-donut-label"><strong>{info.total_invoices}</strong><span>Total invoices</span></div>
              </div>
              <div className="dash-status-legend">{statuses.map(({ name, count, color }) => <div key={name}><i style={{ background: color }} /><span>{name}</span><b>{count}</b></div>)}</div>
            </section>
          </div>
          <div className="dash-secondary">
            <section className="dash-panel">
              <div className="dash-panel-heading"><div><h2>Monthly volume</h2><p>Invoice count and financial value</p></div><Link className="fp-icon" href="/reports" aria-label="Open analytics"><ArrowUpRight size={16} /></Link></div>
              <SeriesChart data={trend} currency={currency} volume animate={!reduce} />
            </section>
            <section className="dash-panel">
              <div className="dash-panel-heading"><div><h2>Exception categories</h2><p>Open findings by category</p></div><Link className="fp-icon" href="/exceptions" aria-label="Open exceptions"><ArrowUpRight size={16} /></Link></div>
              <div className="dash-exceptions">
                {categories.length ? categories.slice(0, 5).map(({ category, count }, index) => (
                  <div key={category}><span>{category}</span><b>{count}</b><div className="dash-meter"><motion.i initial={reduce ? false : { width: 0 }} animate={{ width: `${count / maxCount * 100}%` }} style={{ background: [BLUE, CYAN, GREEN, RED, "#a394ed"][index] }} /></div></div>
                )) : <p className="dash-empty">{exceptions.isError ? "Exception data unavailable." : exceptions.isLoading ? "Loading exceptions…" : "No open exceptions."}</p>}
              </div>
            </section>
            <section className="dash-panel">
              <div className="dash-panel-heading"><div><h2>Recent activity</h2><p>Latest workspace events</p></div><Link className="fp-icon" href="/activity" aria-label="Open activity audit"><ArrowUpRight size={16} /></Link></div>
              <div className="dash-events">
                {activity.data?.length ? activity.data.map((event) => (
                  <Link key={event.id} href={event.entity_type.toLowerCase() === "invoice" ? `/invoices/${event.entity_id}` : "/activity"}>
                    <span className="dash-event-icon">{event.entity_type.toLowerCase() === "invoice" ? <FileText size={14} /> : <Activity size={14} />}</span>
                    <span><b title={event.description}>{event.description}</b><small>{formatDateTime(event.created_at)}</small></span>
                    <ArrowRight size={13} />
                  </Link>
                )) : <p className="dash-empty">{activity.isError ? "Activity unavailable." : activity.isLoading ? "Loading activity…" : "No recent activity."}</p>}
              </div>
            </section>
          </div>
        </>}
      </div>
    </AppShell>
  );
}
