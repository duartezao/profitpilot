"use client";

import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Número grande sem caixa, como na dashboard. */
export function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex min-w-0 flex-col-reverse">
      <dt className="truncate text-xs text-muted-foreground xl:text-[13px]">{label}</dt>
      <dd className="text-xl font-semibold leading-tight tracking-[-0.03em] tabular-nums text-foreground xl:text-3xl">
        {value.toLocaleString("pt-PT")}
      </dd>
    </div>
  );
}

export function Legend({ className, label }: { className: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className={cn("h-2 w-2 rounded-full", className)} aria-hidden />
      {label}
    </li>
  );
}

export function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "py-1 text-base tracking-tight",
        active ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export function ListRow({
  title,
  subtitle,
  value,
  detail,
  onClick,
}: {
  title: string;
  subtitle: string;
  value?: string | null;
  detail?: string | null;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left hover:bg-muted"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          {value && <span className="block text-sm text-foreground">{value}</span>}
          {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
        </span>
      </button>
    </li>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </>
  );
}

export function Out({ href, children }: { href: string; children: ReactNode }) {
  // Só http(s): estes endereços vêm de páginas de terceiros
  if (!/^https?:\/\//i.test(href)) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex max-w-full items-center gap-1 text-foreground underline-offset-2 hover:underline"
    >
      <span className="truncate">{children}</span>
      <ExternalLink className="h-3 w-3 shrink-0" />
    </a>
  );
}
