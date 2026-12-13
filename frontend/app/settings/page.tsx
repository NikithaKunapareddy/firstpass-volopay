"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Building2, Monitor, Moon, Save, Sun, Terminal, Users } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Input, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { formatDate } from "@/lib/format";
import type { Workspace, WorkspaceMember } from "@/types";
import "./settings.css";

const sections = [
  { id: "organization", title: "Organization", icon: Building2 },
  { id: "members", title: "Members", icon: Users },
  { id: "appearance", title: "Appearance", icon: Monitor },
] as const;
const fields = [
  ["name", "Workspace name"], ["legal_name", "Legal entity name"], ["gstin", "GSTIN"], ["country", "Country"], ["default_currency", "Default currency"],
] as const;

export default function SettingsPage() {
  const [active, setActive] = useState<(typeof sections)[number]["id"]>("organization");
  const qc = useQueryClient();
  const { refreshUser } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const workspace = useQuery({ queryKey: ["workspace"], queryFn: () => apiFetch<Workspace>("/api/v1/workspace") });
  const members = useQuery({ queryKey: ["workspace-members"], queryFn: () => apiFetch<WorkspaceMember[]>("/api/v1/workspace/members") });
  const update = useMutation({
    mutationFn: (data: FormData) => apiFetch<Workspace>("/api/v1/workspace", {
      method: "PATCH", body: JSON.stringify(Object.fromEntries(fields.map(([key]) => [key, String(data.get(key) || "").trim() || null]))),
    }),
    onSuccess: (result) => {
      qc.setQueryData(["workspace"], result);
      void qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      void refreshUser();
    },
  });
  return <AppShell>
    <PageHeader title="Workspace settings" subtitle="Manage your organization, members, and personal appearance." />
    <div className="settings-layout">
      <nav aria-label="Settings sections" className="settings-rail">
        {sections.map(({ id, icon: Icon, title }) => <button key={id} aria-pressed={active === id} onClick={() => setActive(id)}><Icon size={15} /> {title}</button>)}
        <Link href="/settings/mcp"><Terminal size={15} /> MCP console <ArrowUpRight size={13} /></Link>
      </nav>
      <section className="settings-content">
        {active === "organization" && <>
          <header><h2>Organization profile</h2><p>Workspace identity and default reporting currency.</p></header>
          {workspace.data ? <form onSubmit={(event) => { event.preventDefault(); update.mutate(new FormData(event.currentTarget)); }}>
            {fields.map(([key, label]) => <label key={key}><span>{label}</span><Input name={key} required={["name", "country", "default_currency"].includes(key)} maxLength={key === "default_currency" ? 3 : key === "gstin" ? 20 : 200} defaultValue={workspace.data[key] || ""} /></label>)}
            <footer><span role={update.error ? "alert" : "status"}>{update.error?.message || (update.isSuccess ? "Workspace saved." : "")}</span><button type="submit" className="fp-action fp-action-primary" disabled={update.isPending}><Save size={15} /> Save profile</button></footer>
          </form> : <p className="settings-message">{workspace.error?.message || "Loading workspace…"}</p>}
        </>}
        {active === "members" && <><header><h2>Members</h2><p>People who have access to this workspace.</p></header>
          <ul className="settings-members">{members.data?.map((person) => <li key={person.id}><span className="fp-avatar">{(person.full_name || person.email || "?")[0].toUpperCase()}</span><span><b>{person.full_name || person.email || "Workspace member"}</b><small>{person.email}</small></span><StatusBadge status={person.role} /><small>{formatDate(person.created_at)}</small></li>)}</ul>
          {!members.data?.length && <p className="settings-message">{members.error?.message || (members.isLoading ? "Loading members…" : "No workspace members.")}</p>}
        </>}
        {active === "appearance" && <><header><h2>Appearance</h2><p>Set the theme for this browser.</p></header>
          <div className="settings-themes">
            {(["light", "dark"] as const).map((value) => <button key={value} aria-pressed={theme === value} data-preview={value} onClick={() => { if (theme !== value) toggleTheme(); }}>
              <span><i /><i /><i /></span>{value === "dark" ? <Moon size={15} /> : <Sun size={15} />}{value === "dark" ? "Dark" : "Light"}
            </button>)}
          </div>
        </>}
      </section>
    </div>
  </AppShell>;
}
