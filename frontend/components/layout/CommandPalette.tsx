"use client";

import React, { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  ClipboardList,
  Cpu,
  FileCheck2,
  FilePlus2,
  Search,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { StatusBadge } from "@/components/ui/primitives";

interface SearchResults {
  invoices: {
    id: string;
    invoice_number: string;
    buyer_name: string;
    status: string;
    total_amount: string;
    currency: string;
  }[];
  buyers: { id: string; name: string; currency: string }[];
  purchase_orders: { id: string; po_number: string; buyer_name: string; status: string }[];
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const { data } = useQuery({
    queryKey: ["global-search", query],
    queryFn: () => apiFetch<SearchResults>(`/api/v1/search?q=${encodeURIComponent(query)}`),
    enabled: open,
  });

  if (!open) return null;

  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  return (
    <Dialog.Root open={open} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fp-dialog-overlay" />
        <Dialog.Content ref={dialog} aria-describedby={undefined} className="fp-dialog fp-command max-w-xl"
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>("input, button:not(:disabled)") || []);
            const current = controls.indexOf(document.activeElement as HTMLElement);
            const direction = event.key === "ArrowDown" ? 1 : -1;
            if (controls.length) {
              event.preventDefault();
              controls[(current + direction + controls.length) % controls.length]?.focus();
            }
          }}>
          <Dialog.Title className="sr-only">Search workspace</Dialog.Title>
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            autoFocus
            aria-label="Search invoices, purchase orders, and buyers"
            maxLength={100}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoices, POs, buyers, or jump to an action..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
          />
          <kbd className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 text-xs">
          <p className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Quick Actions
          </p>
          <div className="grid gap-1 sm:grid-cols-2">
            <button
              onClick={() => go("/invoices/new")}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700 dark:text-slate-200 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
            >
              <FilePlus2 className="h-4 w-4 text-blue-600" />
              Create Invoice Case
            </button>
            <button
              onClick={() => go("/exceptions")}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-amber-50 hover:text-amber-700 dark:text-slate-200 dark:hover:bg-amber-950/50 dark:hover:text-amber-300"
            >
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Open Exceptions Center
            </button>
            <button
              onClick={() => go("/buyers")}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Building2 className="h-4 w-4 text-slate-500" />
              Configure Buyer Rules
            </button>
            <button
              onClick={() => go("/settings/mcp")}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Cpu className="h-4 w-4 text-indigo-500" />
              Claude MCP Integration
            </button>
          </div>

          {data && data.invoices.length > 0 && (
            <>
              <p className="mt-3 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Invoice Cases
              </p>
              {data.invoices.map((inv) => (
                <button
                  key={inv.id}
                  onClick={() => go(`/invoices/${inv.id}`)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="h-3.5 w-3.5 text-blue-600" />
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {inv.invoice_number}
                    </span>
                    <span className="text-slate-500">{inv.buyer_name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {formatCurrency(inv.total_amount, inv.currency)}
                    </span>
                    <StatusBadge status={inv.status} />
                  </div>
                </button>
              ))}
            </>
          )}

          {data && data.purchase_orders.length > 0 && (
            <>
              <p className="mt-3 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Purchase Orders
              </p>
              {data.purchase_orders.map((po) => (
                <button
                  key={po.id}
                  onClick={() => go(`/purchase-orders/${po.id}`)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <div className="flex items-center gap-2">
                    <ClipboardList className="h-3.5 w-3.5 text-teal-600" />
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {po.po_number}
                    </span>
                    <span className="text-slate-500">{po.buyer_name}</span>
                  </div>
                  <StatusBadge status={po.status} />
                </button>
              ))}
            </>
          )}

          {data && data.buyers.length > 0 && (
            <>
              <p className="mt-3 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Buyers
              </p>
              {data.buyers.map((b) => (
                <button
                  key={b.id}
                  onClick={() => go(`/buyers/${b.id}`)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <div className="flex items-center gap-2">
                    <Building2 className="h-3.5 w-3.5 text-slate-500" />
                    <span className="font-semibold text-slate-900 dark:text-white">{b.name}</span>
                  </div>
                  <span className="text-slate-400">{b.currency}</span>
                </button>
              ))}
            </>
          )}
        </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
