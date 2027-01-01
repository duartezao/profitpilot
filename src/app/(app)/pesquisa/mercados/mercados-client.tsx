"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { countryName } from "@/lib/competitor-search/geo";
import { MIN_STORES, readMarkets, STRONG_ADS, type Market, type MarketReading } from "@/lib/research-sheet/markets";
import type { UnifiedStore } from "@/lib/research-sheet/unified";
import { cn } from "@/lib/utils";
import { PrHeader, type PrAccess } from "../pr-header";
import { prRoutes } from "../routes";

const READING: Record<MarketReading, { label: string; className: string }> = {
  crowded: { label: "Muita gente", className: "bg-warning/15 text-warning" },
  opportunity: { label: "Oportunidade", className: "bg-positive/15 text-positive" },
  middle: { label: "Intermédio", className: "bg-muted text-muted-foreground" },
  few: { label: "Poucos dados", className: "text-muted-foreground" },
};
/** Nomes em cada resumo. */
const TOP = 6;

const percent = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
const density = (n: number | null) =>
  n === null ? "—" : n < 0.1 ? "< 0,1" : n.toLocaleString("pt-PT", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function MercadosClient({ stores, share, shared }: PrAccess & { stores: UnifiedStore[] }) {
  const [niche, setNiche] = useState("");
  const [showFew, setShowFew] = useState(false);
  const niches = useMemo(() => {
    const n = new Map<string, number>();
    for (const x of stores.flatMap((s) => s.niches)) n.set(x, (n.get(x) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [stores]);
  const markets = useMemo(() => readMarkets(stores, niche || null), [stores, niche]);
  const routes = prRoutes(shared?.slug);
  const hrefOf = (m: Market) => `${routes.list}?pais=${m.country}`;
  const crowded = markets.filter((m) => m.reading === "crowded").sort((a, b) => b.density! - a.density!);
  const open = markets.filter((m) => m.reading === "opportunity").sort((a, b) => b.strong! - a.strong!);
  const few = markets.filter((m) => m.reading === "few");
  const shown = showFew ? markets : markets.filter((m) => m.reading !== "few");
  const most = markets[0]?.stores ?? 1;

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <PrHeader active="markets" share={share} shared={shared} />

      <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
        <Summary
          title="Muita gente"
          help="Muitas lojas para o número de habitantes"
          markets={crowded}
          value={(m) => `${density(m.density)} por milhão`}
          hrefOf={hrefOf}
        />
        <Summary
          title="Oportunidade de crescimento"
          help="Poucas lojas para o tamanho, mas as que há anunciam muito"
          markets={open}
          value={(m) => `${percent(m.strong)} anunciam muito`}
          hrefOf={hrefOf}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Todos os mercados</h2>
        <select
          value={niche}
          onChange={(e) => setNiche(e.target.value)}
          aria-label="Nicho"
          className="cursor-pointer rounded-full bg-muted px-3.5 py-2 text-sm text-foreground [&>option]:bg-popover"
        >
          <option value="">Todos os nichos</option>
          {niches.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </div>

      {markets.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Ainda não há lojas.</p>
      ) : (
        <ul className="divide-y divide-border">
          <li className={cn(ROW, "hidden py-2 text-xs text-muted-foreground lg:grid")} aria-hidden>
            <span>País</span>
            <span>Lojas ativas</span>
            <span className="text-right">Por milhão</span>
            <span className="text-right">Anunciam muito</span>
            <span className="text-right">A bater o KPI</span>
            <span>Nichos mais comuns</span>
            <span>Leitura</span>
          </li>
          {shown.map((m) => (
            <li key={m.country}>
              <Link href={hrefOf(m)} prefetch={false} className={cn(ROW, "py-3 text-sm hover:bg-muted/60")}>
                <span className="font-medium text-foreground">{countryName(m.country)}</span>
                <span className="col-span-2 row-start-2 space-y-1 lg:col-span-1 lg:row-start-auto">
                  <span className="flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <span className="bg-sky-400" style={{ width: `${(m.facebook / most) * 100}%` }} />
                    <span className="bg-accent" style={{ width: `${((m.stores - m.facebook) / most) * 100}%` }} />
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    <span className="text-foreground">{m.stores.toLocaleString("pt-PT")}</span> · {m.google} Google ·{" "}
                    {m.facebook} Facebook
                  </span>
                </span>
                <Value label="por milhão">{density(m.density)}</Value>
                <Value label="anunciam muito">{percent(m.strong)}</Value>
                <Value label="a bater o KPI">{m.winning || "—"}</Value>
                <span className="col-span-2 truncate text-xs text-muted-foreground lg:col-span-1 lg:text-sm">
                  <span className="lg:hidden">
                    {density(m.density)} por milhão · {percent(m.strong)} anunciam muito
                    {m.niches.length > 0 && " · "}
                  </span>
                  {m.niches.slice(0, 3).join(", ")}
                </span>
                <span className="col-start-2 row-start-1 justify-self-end lg:col-start-auto lg:row-start-auto lg:justify-self-start">
                  <span className={cn("rounded-full px-2 py-0.5 text-xs", READING[m.reading].className)}>
                    {READING[m.reading].label}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {few.length > 0 && (
        <button
          type="button"
          onClick={() => setShowFew(!showFew)}
          className="self-start text-sm text-muted-foreground hover:text-foreground"
        >
          {showFew ? "Esconder" : "Mostrar"} {few.length} {few.length === 1 ? "país" : "países"} com poucos dados
        </button>
      )}

      <div className="max-w-3xl space-y-1.5 text-xs leading-relaxed text-muted-foreground">
        <p>
          <span className="text-foreground">Como se lê:</span> comparamos as lojas ativas que estão nas tuas listas com o
          número de habitantes de cada país. «Muita gente» está bem acima do mercado típico da lista. «Oportunidade»
          tem menos lojas do que ele, mas a parte que anuncia muito é igual ou maior.
        </p>
        <p>
          Uma loja «anuncia muito» quando tem {STRONG_ADS.google} ou mais anúncios no Google, {STRONG_ADS.facebook} ou mais no
          Facebook, ou uma coleção ou produto a bater o KPI. Países com menos de {MIN_STORES} lojas não têm leitura.
        </p>
        <p>É uma estimativa: um país onde ainda se procurou pouco parece mais vazio do que é.</p>
      </div>
    </div>
  );
}

const ROW =
  "grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-3 lg:grid-cols-[1.2fr_2fr_0.8fr_0.8fr_0.8fr_2fr_1fr]";

/** Número da tabela; em ecrã pequeno vai na linha de baixo. */
function Value({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="hidden text-right tabular-nums text-foreground lg:block" title={label}>
      {children}
    </span>
  );
}

function Summary({
  title,
  help,
  markets,
  value,
  hrefOf,
}: {
  title: string;
  help: string;
  markets: Market[];
  value: (m: Market) => string;
  hrefOf: (m: Market) => string;
}) {
  return (
    <section>
      <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
      <p className="text-xs text-muted-foreground">{help}</p>
      {markets.length === 0 ? (
        <p className="pt-3 text-sm text-muted-foreground">Nenhum mercado neste momento.</p>
      ) : (
        <ol className="pt-2">
          {markets.slice(0, TOP).map((m) => (
            <li key={m.country}>
              <Link
                href={hrefOf(m)}
                prefetch={false}
                className="flex items-baseline justify-between gap-3 rounded-[10px] py-1.5 text-sm hover:text-foreground"
              >
                <span className="font-medium text-foreground">{countryName(m.country)}</span>
                <span className="text-xs text-muted-foreground">
                  {m.stores} lojas · {value(m)}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
