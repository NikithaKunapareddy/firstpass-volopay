"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Braces, Check, Copy, KeyRound, Play, Plus, Terminal } from "lucide-react";
import { z } from "zod";
import { AppShell } from "@/components/layout/AppShell";
import { Input, Modal, PageHeader, Select, StatusBadge } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { ActivityEvent, McpApiKey, McpApiKeyCreated, McpInfo } from "@/types";
import "./console.css";

const argumentObject = z.record(z.unknown());

export default function McpConsole() {
  const qc = useQueryClient();
  const [selection, setSelection] = useState("");
  const [section, setSection] = useState<"tools" | "keys" | "history">("tools");
  const [args, setArgs] = useState("{}");
  const [create, setCreate] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [revoke, setRevoke] = useState<McpApiKey | null>(null);
  const [copied, setCopied] = useState("");
  const info = useQuery({ queryKey: ["mcp-info"], queryFn: () => apiFetch<McpInfo>("/api/v1/mcp/info") });
  const keys = useQuery({ queryKey: ["mcp-keys"], queryFn: () => apiFetch<McpApiKey[]>("/api/v1/mcp/keys") });
  const history = useQuery({ queryKey: ["activity", "mcp"], queryFn: () => apiFetch<ActivityEvent[]>("/api/v1/activity?entity_type=MCP_TOOL&limit=100") });
  const current = info.data?.tools.find((tool) => tool.name === selection) || info.data?.tools[0];
  const lastCall = history.data?.find((item) => item.metadata_json?.tool === current?.name);
  const execute = useMutation({
    mutationFn: () => {
      if (!current) throw new Error("Choose a tool.");
      const parsed = argumentObject.safeParse(JSON.parse(args));
      if (!parsed.success) throw new Error("Arguments must be a JSON object.");
      return apiFetch<unknown>("/api/v1/mcp/playground", { method: "POST", body: JSON.stringify({ tool_name: current.name, arguments: parsed.data }) });
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["activity"] }); },
  });
  const createKey = useMutation({
    mutationFn: (data: FormData) => apiFetch<McpApiKeyCreated>("/api/v1/mcp/keys", {
      method: "POST", body: JSON.stringify({
        name: data.get("name"), scopes: data.get("scope") === "write" ? ["read", "write"] : ["read"],
        expires_in_days: data.get("expiry") ? Number(data.get("expiry")) : null,
      }),
    }),
    onSuccess: (item) => { setCreate(false); setSecret(item.raw_key); void qc.invalidateQueries({ queryKey: ["mcp-keys"] }); },
  });
  const revokeKey = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/mcp/keys/${id}/revoke`, { method: "POST" }),
    onSuccess: () => { setRevoke(null); void qc.invalidateQueries({ queryKey: ["mcp-keys"] }); },
  });
  function chooseTool(name: string) {
    setSelection(name);
    setArgs("{}");
    execute.reset();
  }
  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopied(label); }
    catch { setCopied("unavailable"); }
  }
  return <AppShell>
    <PageHeader title="MCP developer console" subtitle="Inspect the registered tools and run authenticated calls using workspace data."
      actions={<button className="fp-action fp-action-primary" onClick={() => { createKey.reset(); setCreate(true); }}><Plus size={16} /> Create API key</button>} />
    <div className="console-endpoint"><span className="console-icon"><Terminal size={19} /></span><div><b>Streamable HTTP endpoint</b><code>{info.data?.endpoint_url || (info.error ? "Endpoint unavailable" : "Loading…")}</code></div>
      {info.data && <><button className="fp-icon" aria-label="Copy MCP endpoint" onClick={() => { void copy(info.data!.endpoint_url, "endpoint"); }}>{copied === "endpoint" ? <Check size={15} /> : <Copy size={15} />}</button><StatusBadge status={info.data.status === "online" ? "ACTIVE" : "OFFLINE"} /></>}
    </div>
    {info.data && <div className="console-auth"><KeyRound size={14} /> <code>{info.data.auth_header}</code> <span>API key header · Official MCP SDK</span></div>}
    {copied === "unavailable" && <p className="console-muted" role="status">Clipboard unavailable. Select the displayed text to copy it.</p>}
    <div className="console-tabs fp-segments" aria-label="MCP console sections">
      {([["tools", "Tool playground"], ["keys", "API keys"], ["history", "Execution history"]] as const).map(([id, title]) => <button key={id} aria-pressed={section === id} onClick={() => setSection(id)}>{title}</button>)}
    </div>
    {section === "tools" && <div className="console-layout">
      <label className="console-tool-select">Tool
        <Select aria-label="Choose MCP tool" value={current?.name || ""} disabled={execute.isPending || !current} onChange={(event) => chooseTool(event.target.value)}>
          {info.data?.tools.map((tool) => <option key={tool.name}>{tool.name}</option>)}
        </Select>
      </label>
      <nav className="console-tools" aria-label="Available MCP tools">
        <h2>Tools <small>{info.data?.tools.length ?? "—"}</small></h2>
        {info.data?.tools.map((tool) => <button key={tool.name} aria-pressed={current?.name === tool.name} disabled={execute.isPending} onClick={() => chooseTool(tool.name)}>
          <Braces size={14} /><span>{tool.name}</span><small>{tool.scope}</small>
        </button>)}
      </nav>
      <section className="console-workbench">
        {current ? <>
          <header><div><h2>{current.name}</h2><p>{current.description}</p></div><span className="console-scope">{current.scope}</span></header>
          <form onSubmit={(event) => { event.preventDefault(); execute.mutate(); }}>
            <label>Arguments<textarea aria-label="JSON tool arguments" spellCheck={false} value={args} onChange={(event) => setArgs(event.target.value)} /></label>
            <div className="console-run"><span>{lastCall ? `Last call ${formatDateTime(lastCall.created_at)}` : "No recorded calls"}</span>
              <button className="fp-action fp-action-primary" disabled={execute.isPending} type="submit"><Play size={14} /> {execute.isPending ? "Running…" : "Run tool"}</button>
            </div>
          </form>
          <div className="console-output"><h3>Structured response</h3>
            {execute.error ? <pre role="alert">{execute.error.message}</pre> : execute.data ? <pre>{JSON.stringify(execute.data, null, 2)}</pre> : <p>Run the selected tool to inspect its response.</p>}
          </div>
          <details className="console-schema"><summary>Input schema</summary><pre>{JSON.stringify(current.input_schema, null, 2)}</pre></details>
          {current.output_schema && <details className="console-schema"><summary>Output schema</summary><pre>{JSON.stringify(current.output_schema, null, 2)}</pre></details>}
        </> : <p className="console-muted">{info.error?.message || "Loading tool catalog…"}</p>}
      </section>
    </div>}
    {section === "keys" && <section className="console-table">
      <table className="fp-adaptive-table" role="table" aria-label="MCP API keys"><thead role="rowgroup"><tr role="row">{["API key", "Permissions", "Last used", "Expires", "Status", "Action"].map((title) => <th key={title} role="columnheader" scope="col">{title}</th>)}</tr></thead>
        <tbody role="rowgroup">{keys.data?.map((key) => <tr key={key.id} role="row"><td role="cell"><b>{key.name}</b><code>{key.key_prefix}…</code></td><td role="cell"><span className="fp-mobile-table-label">Permissions</span>{key.scopes}</td><td role="cell"><span className="fp-mobile-table-label">Last used</span>{formatDateTime(key.last_used_at)}</td><td role="cell"><span className="fp-mobile-table-label">Expires</span>{formatDateTime(key.expires_at)}</td><td role="cell"><span className="fp-mobile-table-label">Status</span><StatusBadge status={key.revoked_at ? "REVOKED" : key.expires_at && Date.parse(key.expires_at) < Date.now() ? "EXPIRED" : "ACTIVE"} /></td>
          <td role="cell" className="console-key-action">{!key.revoked_at && <button className="fp-action" onClick={() => { revokeKey.reset(); setRevoke(key); }}>Revoke</button>}</td></tr>)}</tbody>
      </table>
      {!keys.data?.length && <p className="console-muted">{keys.error?.message || (keys.isLoading ? "Loading keys…" : "No API keys.")}</p>}
    </section>}
    {section === "history" && <section className="console-table">
      <table className="fp-adaptive-table" role="table" aria-label="MCP execution history"><thead role="rowgroup"><tr role="row">{["Tool", "Source", "Actor", "Executed", "Result"].map((title) => <th key={title} role="columnheader" scope="col">{title}</th>)}</tr></thead>
        <tbody role="rowgroup">{history.data?.map((event) => <tr key={event.id} role="row"><td role="cell"><code>{String(event.metadata_json?.tool || "—")}</code></td><td role="cell"><span className="fp-mobile-table-label">Source</span>{String(event.metadata_json?.source || "—")}</td><td role="cell"><span className="fp-mobile-table-label">Actor</span>{event.actor_label || "—"}</td><td role="cell"><span className="fp-mobile-table-label">Executed</span>{formatDateTime(event.created_at)}</td><td role="cell"><span className="fp-mobile-table-label">Result</span><StatusBadge status={event.metadata_json?.ok ? "PASSED" : "FAILED"} /></td></tr>)}</tbody>
      </table>
      {!history.data?.length && <p className="console-muted">{history.error?.message || (history.isLoading ? "Loading calls…" : "No recorded calls.")}</p>}
    </section>}
    <Modal open={create} onClose={() => setCreate(false)} title="Create an MCP API key">
      <form className="console-key-form" onSubmit={(event) => { event.preventDefault(); createKey.mutate(new FormData(event.currentTarget)); }}>
        <label>Key name<Input name="name" required maxLength={120} /></label>
        <label>Permissions<Select name="scope"><option value="read">Read</option><option value="write">Read and write</option></Select></label>
        <label>Expiration in days (optional)<Input name="expiry" type="number" min={1} max={3650} /></label>
        {createKey.error && <p role="alert">{createKey.error.message}</p>}
        <button type="submit" className="fp-action fp-action-primary" disabled={createKey.isPending}>Generate key</button>
      </form>
    </Modal>
    <Modal open={Boolean(secret)} onClose={() => setSecret(null)} title="Copy your API key">
      <div className="console-key-form"><p>The full key appears only once.</p><code className="console-secret">{secret}</code><button className="fp-action" onClick={() => { void copy(secret || "", "secret"); }}>{copied === "secret" ? "Copied" : "Copy key"}</button></div>
    </Modal>
    <Modal open={Boolean(revoke)} onClose={() => setRevoke(null)} title="Revoke API key?">
      <div className="console-key-form"><p>Integrations using {revoke?.name} will lose access.</p>{revokeKey.error && <p role="alert">{revokeKey.error.message}</p>}
        <button className="fp-action fp-action-primary" disabled={revokeKey.isPending} onClick={() => { if (revoke) revokeKey.mutate(revoke.id); }}>Revoke key</button></div>
    </Modal>
  </AppShell>;
}
