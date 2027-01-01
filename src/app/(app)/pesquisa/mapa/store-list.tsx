"use client";

import { ChevronDown, ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { countryName } from "@/lib/competitor-search/geo";
import type { MapStore } from "@/lib/competitor-search/map-types";
import { cn } from "@/lib/utils";
import { plural, shortDate, type Sort } from "./format";

const STATUS: Record<MapStore["status"], { label: string; dot: string }> = {
  confirmed: { label: "Confirmada", dot: "bg-accent" },
  probable: { label: "Provável", dot: "bg-warning" },
  unchecked: { label: "Por verificar", dot: "bg-chart-neutral" },
  no_owner: { label: "Sem empresa", dot: "bg-chart-neutral" },
};
const STATE: Record<NonNullable<MapStore["state"]>, string | null> = {
  open: null,
  locked: "com password",
  closed: "fechada",
  unreachable: "não abre",
};
const ORDER: MapStore["status"][] = ["confirmed", "probable", "unchecked", "no_owner"];

export function StoreList({
  stores,
  sort = "stores",
  companyNames,
  onOpenCompany,
}: {
  stores: MapStore[];
  sort?: Sort;
  companyNames?: Map<string, string>;
  onOpenCompany?: (id: string) => void;
}) {
  const sorted = [...stores].sort(
    (a, b) =>
      (sort === "ads" ? b.activeAdCount - a.activeAdCount : 0) ||
      (sort === "stores" ? ORDER.indexOf(a.status) - ORDER.indexOf(b.status) : 0) ||
      a.host.localeCompare(b.host),
  );
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto pr-1">
      {sorted.map((s) => (
        <li key={s.id}>
          <details className="group rounded-[10px] open:bg-muted">
            <summary className="flex cursor-pointer list-none items-center gap-3 rounded-[10px] px-3 py-2.5 hover:bg-muted">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS[s.status].dot)} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-foreground">{s.host}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[
                    s.country ? countryName(s.country) : "País desconhecido",
                    s.status !== "confirmed" && STATUS[s.status].label.toLowerCase(),
                    s.state && STATE[s.state],
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {s.activeAdCount > 0 && (
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {plural(s.activeAdCount, "anúncio", "anúncios")}
                </span>
              )}
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-2.5 px-3 pb-3 pl-8 text-xs text-muted-foreground">
              {onOpenCompany &&
                s.companyIds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onOpenCompany(id)}
                    className="block text-left font-medium text-foreground hover:underline"
                  >
                    {companyNames?.get(id)}
                  </button>
                ))}
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <Fact label="Ligação">
                  {STATUS[s.status].label}
                  {s.reason && <span className="block text-muted-foreground">{s.reason}</span>}
                </Fact>
                {s.niche && <Fact label="Nicho">{s.niche}</Fact>}
                {s.campaigns && s.campaigns.length > 0 && <Fact label="Campanha">{s.campaigns.join(", ")}</Fact>}
                {s.advertisers.length > 0 && <Fact label="Anunciante">{s.advertisers.join(", ")}</Fact>}
                <Fact label="Anúncios">{s.adsKnown ? s.activeAdCount.toLocaleString("pt-PT") : "Por verificar"}</Fact>
                {s.lastCheckedAt && <Fact label="Verificada">{shortDate(s.lastCheckedAt)}</Fact>}
              </dl>
              {s.notes && <p className="break-words">{s.notes}</p>}
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                <Out href={`https://${s.host}`}>Abrir loja</Out>
                <Out
                  href={`https://adstransparency.google.com/?region=anywhere&domain=${encodeURIComponent(s.host)}`}
                >
                  Ver anúncios
                </Out>
                {s.foundOn && <Out href={s.foundOn}>Ver nome da empresa</Out>}
              </div>
              {s.landingUrls.length > 0 && (
                <ul className="space-y-1">
                  {s.landingUrls.map((url) => (
                    <li key={url} className="truncate">
                      <Out href={url}>{url.replace(/^https?:\/\/(www\.)?/, "")}</Out>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </>
  );
}

function Out({ href, children }: { href: string; children: ReactNode }) {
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
