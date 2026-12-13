"use client";

import React, { useState } from "react";
import { clsx } from "clsx";
import { motion } from "framer-motion";
import * as Dialog from "@radix-ui/react-dialog";
import { Slot } from "@radix-ui/react-slot";
import { X } from "lucide-react";
import { formatStatusLabel } from "@/lib/format";

export type ButtonVariant =
  | "primary"
  | "spectrum"
  | "emerald"
  | "violet"
  | "amber"
  | "secondary"
  | "outline"
  | "danger"
  | "ghost";

export function Button({
  children,
  variant = "primary",
  size = "md",
  className,
  asChild = false,
  type = "button",
  ...props
}: Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  "onAnimationStart" | "onDrag" | "onDragEnd" | "onDragStart"
> & {
  variant?: ButtonVariant;
  asChild?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const primary = variant === "primary" || variant === "spectrum";
  const Component = asChild ? Slot : "button";
  return (
    <Component
      className={clsx(
        "fp-action",
        primary && "fp-action-primary",
        variant === "danger" && "fp-button-danger",
        variant === "ghost" && "fp-button-ghost",
        size === "sm" && "fp-button-sm",
        size === "lg" && "fp-button-lg",
        className,
      )}
      type={asChild ? undefined : type}
      {...props}
    >
      {children}
    </Component>
  );
}

export type TiltAccent = "blue" | "emerald" | "violet" | "orange" | "red" | "spectrum";

const TILT_ACCENTS: Record<TiltAccent, string> = {
  blue: "hover:border-[#3578F6]/60 hover:shadow-[0_14px_34px_-12px_rgba(53,120,246,0.35)]",
  emerald: "hover:border-[#10B981]/60 hover:shadow-[0_14px_34px_-12px_rgba(16,185,129,0.35)]",
  violet: "hover:border-[#8B5CF6]/60 hover:shadow-[0_14px_34px_-12px_rgba(139,92,246,0.35)]",
  orange: "hover:border-[#F97316]/60 hover:shadow-[0_14px_34px_-12px_rgba(249,115,22,0.35)]",
  red: "hover:border-[#F16A73]/60 hover:shadow-[0_14px_34px_-12px_rgba(241,106,115,0.35)]",
  spectrum: "hover:border-[#39D6E8]/60 hover:shadow-[0_16px_38px_-12px_rgba(139,92,246,0.35)]",
};

export function TiltCard3D({
  children,
  accent = "blue",
  className,
  onClick,
}: {
  children: React.ReactNode;
  accent?: TiltAccent;
  className?: string;
  onClick?: () => void;
}) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -y * 7, ry: x * 8 });
  };

  return (
    <div className="perspective-1000">
      <motion.div
        onMouseMove={handleMove}
        onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
        onClick={onClick}
        animate={{ rotateX: tilt.rx, rotateY: tilt.ry }}
        transition={{ type: "spring", stiffness: 260, damping: 22 }}
        className={clsx(
          "preserve-3d rounded-2xl border border-slate-200/85 bg-white transition-colors duration-200 dark:border-[#24344D] dark:bg-[#152238]",
          TILT_ACCENTS[accent],
          onClick && "cursor-pointer",
          className
        )}
      >
        {children}
      </motion.div>
    </div>
  );
}

export function Card({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        "rounded-2xl border border-slate-200/90 bg-white shadow-sm transition-colors dark:border-[#24344D] dark:bg-[#152238]",
        className
      )}
    >
      {children}
    </div>
  );
}

function badgeClasses(status: string): { pill: string; dot: string } {
  switch (status?.toUpperCase()) {
    case "READY_FOR_SUBMISSION":
    case "READY":
    case "ACTIVE":
    case "RESOLVED":
    case "PAID":
    case "PASSED":
      return {
        pill: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
        dot: "bg-emerald-500",
      };
    case "SUBMITTED":
    case "ACKNOWLEDGED":
    case "PARTIALLY_BILLED":
    case "RECEIVED":
      return {
        pill: "bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
        dot: "bg-blue-500",
      };
    case "NEEDS_REVIEW":
    case "WARNING":
    case "WAIVED":
      return {
        pill: "bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800",
        dot: "bg-orange-500",
      };
    case "DRAFT":
      return {
        pill: "bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800",
        dot: "bg-violet-500",
      };
    case "BLOCKED":
    case "DISPUTED":
    case "ERROR":
    case "CANCELLED":
    case "FAILED":
      return {
        pill: "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800",
        dot: "bg-red-500",
      };
    default:
      return {
        pill: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
        dot: "bg-slate-400",
      };
  }
}

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const { pill, dot } = badgeClasses(status || "");
  return (
    <span
      className={clsx(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight",
        pill
      )}
    >
      <span className={clsx("h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
      {formatStatusLabel(status)}
    </span>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={clsx(
        "fp-input w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-50 dark:border-[#24344D] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:disabled:bg-slate-900",
        className
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={clsx(
        "fp-input w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-[#24344D] dark:bg-[#0B1220] dark:text-slate-100",
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={clsx(
        "fp-input w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-[#24344D] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500",
        className
      )}
      {...props}
    />
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fp-dialog-overlay" />
        <Dialog.Content aria-describedby={undefined} className={clsx("fp-dialog", maxWidth)}>
          <header>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="fp-icon" aria-label="Close dialog"><X size={17} /></Dialog.Close>
          </header>
          <div className="fp-dialog-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="fp-page-heading">
      <div className="min-w-0">
        <h1 className="fp-page-title">
          {title}
        </h1>
        {subtitle && (
          <p className="fp-page-description">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
