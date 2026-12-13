"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity, ArrowDownUp, ArrowUpRight, Bell, Building2, ChartNoAxesCombined, Check,
  ChevronDown, ChevronRight, CircleAlert, Command, FileText, FolderOpen, LayoutGrid,
  LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, Sun, Terminal, X,
} from "lucide-react";
import { apiFetch, setSelectedWorkspace } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { CommandPalette } from "@/components/layout/CommandPalette";
import type { DashboardSummary, UserProfile, Workspace } from "@/types";

const groups = [
  { label: "Operations", links: [
    { href: "/dashboard", label: "Overview", icon: LayoutGrid },
    { href: "/invoices", label: "Invoices", icon: FileText },
    { href: "/exceptions", label: "Exceptions", icon: CircleAlert },
  ] },
  { label: "Trade", links: [
    { href: "/buyers", label: "Buyers", icon: Building2 },
    { href: "/purchase-orders", label: "Purchase orders", icon: ArrowDownUp },
    { href: "/documents", label: "Documents", icon: FolderOpen },
  ] },
  { label: "Insights", links: [
    { href: "/reports", label: "Analytics", icon: ChartNoAxesCombined },
    { href: "/activity", label: "Activity audit", icon: Activity },
  ] },
  { label: "Administration", links: [
    { href: "/settings/mcp", label: "MCP console", icon: Terminal },
    { href: "/settings", label: "Settings", icon: Settings },
  ] },
];

function activeLink(path: string, href: string) {
  return path === href || (href !== "/settings" && path.startsWith(href + "/"));
}

function initials(value: string) {
  return value.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function MenuContent({ children, label }: { children: ReactNode; label: string }) {
  return (
    <Dropdown.Portal>
      <Dropdown.Content className="fp-popover" align="end" sideOffset={9}>
        <Dropdown.Label className="fp-menu-label">{label}</Dropdown.Label>
        {children}
      </Dropdown.Content>
    </Dropdown.Portal>
  );
}

function Sidebar({ collapsed, user, path, close, openCount }: {
  collapsed: boolean; user: UserProfile; path: string; close?: () => void; openCount?: number;
}) {
  const [switchError, setSwitchError] = useState("");
  const { data: workspaces } = useQuery({
    queryKey: ["accessible-workspaces", user.user_id],
    queryFn: () => apiFetch<Workspace[]>("/api/v1/workspaces"),
  });
  async function switchWorkspace(id: string) {
    if (id === user.workspace_id) return;
    try {
      await apiFetch<UserProfile>("/api/v1/auth/me", { headers: { "X-Workspace-Id": id } });
      setSelectedWorkspace(id);
      window.location.assign("/dashboard");
    } catch { setSwitchError("Workspace could not be opened."); }
  }

  return (
    <div className="fp-sidebar-inner">
      <Link href="/dashboard" onClick={close} className="fp-brand" aria-label="FirstPass overview">
        <span className="fp-brand-mark"><span /><span /><span /></span>
        {!collapsed && <strong>first<span>pass</span><i>.</i></strong>}
      </Link>
      <div className="fp-workspace">
        <Dropdown.Root>
          <Dropdown.Trigger className="fp-workspace-trigger" aria-label="Workspace menu">
            <span className="fp-workspace-symbol">{initials(user.workspace_name)}</span>
            {!collapsed && <><span className="min-w-0 text-left"><b>{user.workspace_name}</b><small>Workspace</small></span><ChevronDown size={13} className="ml-auto shrink-0" /></>}
          </Dropdown.Trigger>
          <MenuContent label="Current workspace">
            {workspaces?.length ? workspaces.map((workspace) => <Dropdown.Item key={workspace.id} className="fp-menu-item"
              onSelect={() => { void switchWorkspace(workspace.id); }}>{workspace.id === user.workspace_id ? <Check size={15} /> : <Building2 size={15} />}{workspace.name}</Dropdown.Item>)
              : <Dropdown.Item className="fp-menu-item"><Check size={15} />{user.workspace_name}</Dropdown.Item>}
            <Dropdown.Item asChild className="fp-menu-item"><Link href="/settings" onClick={close}><Settings size={15} /> Workspace settings</Link></Dropdown.Item>
          </MenuContent>
        </Dropdown.Root>
        {switchError && <p className="text-[11px] text-rose-500" role="alert">{switchError}</p>}
      </div>
      <nav className="fp-navigation" aria-label="Main navigation">
        {groups.map(({ label, links }) => (
          <div className="fp-nav-group" key={label}>
            {!collapsed && <p>{label}</p>}
            {links.map(({ href, label: name, icon: Icon }) => {
              const active = activeLink(path, href);
              return (
                <Link key={href} href={href} title={collapsed ? name : undefined} aria-label={name} aria-current={active ? "page" : undefined} onClick={close} className="fp-nav-link">
                  {active && <motion.span layoutId={close ? "mobile-nav" : "desktop-nav"} className="fp-nav-active" />}
                  <Icon size={16} strokeWidth={1.7} />
                  {!collapsed && <span>{name}</span>}
                  {!collapsed && href === "/exceptions" && !!openCount && <small>{openCount}</small>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="fp-sidebar-foot">
        <span className="fp-avatar">{initials(user.full_name || user.email)}</span>
        {!collapsed && <span className="min-w-0"><b>{user.full_name || user.email}</b><small>{user.role.toLowerCase()}</small></span>}
        {close && <button className="fp-icon ml-auto" onClick={close} aria-label="Close navigation"><X size={16} /></button>}
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const reduce = useReducedMotion();
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [command, setCommand] = useState(false);
  const { data: summary } = useQuery({
    queryKey: ["dashboard-summary", ""],
    queryFn: () => apiFetch<DashboardSummary>("/api/v1/dashboard/summary"),
    enabled: Boolean(user),
  });

  useEffect(() => { setCollapsed(localStorage.getItem("firstpass_sidebar_collapsed") === "true"); }, []);
  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommand((open) => !open);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  if (!user) return <div role="status" className="fp-boot"><span className="fp-brand-mark"><span /><span /><span /></span> Opening FirstPass</div>;

  const current = groups.flatMap((group) => group.links).find((item) => activeLink(path, item.href));
  return (
    <div className="fp-shell" data-collapsed={collapsed}>
      <aside className="fp-sidebar"><Sidebar collapsed={collapsed} user={user} path={path} openCount={summary?.blocked_invoices} /></aside>
      <div className="fp-main">
        <header className="fp-topbar">
          <div className="fp-breadcrumbs">
            <Dialog.Root open={mobile} onOpenChange={setMobile}>
              <Dialog.Trigger className="fp-icon fp-mobile-nav" aria-label="Open navigation"><Menu size={20} /></Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fp-nav-overlay" />
                <Dialog.Content className="fp-nav-drawer" aria-describedby={undefined}>
                  <Dialog.Title className="sr-only">Navigation</Dialog.Title>
                  <Sidebar collapsed={false} user={user} path={path} close={() => setMobile(false)} openCount={summary?.blocked_invoices} />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            <button type="button" className="fp-icon fp-collapse" onClick={() => { localStorage.setItem("firstpass_sidebar_collapsed", String(!collapsed)); setCollapsed(!collapsed); }} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
            <span className="fp-crumb-workspace">{user.workspace_name}</span><ChevronRight className="fp-crumb-workspace" size={13} />
            <Link href={current?.href || "/dashboard"}>{current?.label || "Overview"}</Link>
            {path !== current?.href && <><ChevronRight size={13} className="fp-crumb-detail" /><strong className="fp-crumb-detail">{path.endsWith("/new") ? "New invoice" : "Details"}</strong></>}
          </div>
          <div className="fp-top-actions">
            <button type="button" className="fp-search" onClick={() => setCommand(true)} aria-label="Search workspace"><Search size={16} /><span>Search workspace</span><kbd><Command size={10} /> K</kbd></button>
            <Dropdown.Root>
              <Dropdown.Trigger className="fp-icon fp-bell" aria-label="Notifications"><Bell size={17} />{!!summary?.attention_required_count && <i />}</Dropdown.Trigger>
              <MenuContent label="Invoices requiring attention">
                {summary?.attention_queue.length ? summary.attention_queue.slice(0, 5).map((item) => (
                  <Dropdown.Item key={item.id} asChild className="fp-menu-item"><Link href={`/invoices/${item.id}`}><FileText size={14} /><span>{item.invoice_number}<small>{item.buyer_name}</small></span><ChevronRight size={13} className="ml-auto" /></Link></Dropdown.Item>
                )) : <div className="fp-menu-item">{summary ? "You’re all caught up." : "Loading notifications…"}</div>}
                <Dropdown.Item asChild className="fp-menu-item"><Link href="/exceptions"><ArrowUpRight size={15} /> Exception center</Link></Dropdown.Item>
              </MenuContent>
            </Dropdown.Root>
            <button type="button" className="fp-icon fp-theme" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <Dropdown.Root>
              <Dropdown.Trigger className="fp-avatar" aria-label="Account menu">{initials(user.full_name || user.email)}</Dropdown.Trigger>
              <MenuContent label={user.full_name || user.email}>
                <Dropdown.Item className="fp-menu-item" onSelect={toggleTheme}>{theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}{theme === "dark" ? "Light appearance" : "Dark appearance"}</Dropdown.Item>
                <Dropdown.Item className="fp-menu-item" asChild><Link href="/settings"><Settings size={15} /> Settings</Link></Dropdown.Item>
                <Dropdown.Item className="fp-menu-item" onSelect={logout}><LogOut size={15} /> Sign out</Dropdown.Item>
              </MenuContent>
            </Dropdown.Root>
            {path !== "/dashboard" && path !== "/invoices/new" && <Link href="/invoices/new" className="fp-icon fp-header-create" aria-label="New invoice"><Plus size={18} /></Link>}
          </div>
        </header>
        <motion.main
          key={path}
          initial={reduce ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="fp-page"
        >{children}</motion.main>
      </div>
      <CommandPalette open={command} onClose={() => setCommand(false)} />
    </div>
  );
}
