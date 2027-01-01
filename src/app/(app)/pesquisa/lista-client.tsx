"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UNKNOWN } from "@/lib/competitor-search/filters";
import { countryName } from "@/lib/competitor-search/geo";
import { facetOptions, toggleChoice } from "@/lib/facets";
import type { ResearchItemView } from "@/lib/research";
import type { SheetState } from "@/lib/research-sheet/sync";
import {
  listUnified,
  NO_UNIFIED_FILTERS,
  UNIFIED_FILTERS,
  type UnifiedFilter,
  type UnifiedFilters,
  type UnifiedSort,
  type UnifiedStore,
} from "@/lib/research-sheet/unified";
import { cn } from "@/lib/utils";
import { SearchFilters } from "./filter-pills";
import { plural } from "./mapa/format";
import { PrEntries } from "./pr-entries";
import { PrHeader, Segment, type PrAccess } from "./pr-header";
import { prRoutes } from "./routes";
import { SheetStatus } from "./sheet-status";

const LABEL: Record<UnifiedFilter, string> = {
  source: "Origem",
  market: "País",
  niche: "Nicho",
  pr: "PR",
  state: "Estado",
};
const OPTION: Record<string, string> = {
  google: "Google",
  facebook: "Facebook",
  both: "Nos dois",
  collection: "Com coleções",
  product: "Com produtos",
  none: "Sem PR",
  [UNKNOWN]: "Por saber",
};
const ORDER: Partial<Record<UnifiedFilter, string[]>> = {
  source: ["google", "facebook", "both"],
  pr: ["collection", "product", "none"],
  state: ["Ativa", "Em observação", "Inativa", UNKNOWN],
};
/** Linhas de cada vez: a lista completa tem mais de mil. */
const PAGE = 100;

export function ListaClient({
  stores,
  entries,
  sheet,
  canEdit,
  canLink,
  market,
  share,
  shared,
}: PrAccess & {
  stores: UnifiedStore[];
  entries: ResearchItemView[];
  sheet: SheetState | null;
  canEdit: boolean;
  canLink: boolean;
  /** País escolhido nos mercados. */
  market: string | null;
}) {
  const [view, setView] = useState<"stores" | "entries">("stores");
  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      <PrHeader
        active="list"
        share={share}
        shared={shared}
        segment={
          <Segment
            label="Mostrar"
            value={view}
            onChange={setView}
            options={[
              { value: "stores", label: "Lojas" },
              { value: "entries", label: "Coleções e produtos" },
            ]}
          />
        }
        status={!shared && <SheetStatus sheet={sheet} canLink={canLink} />}
      />
      {view === "stores" ? (
        <StoresList stores={stores} market={market} shared={shared} />
      ) : (
        <PrEntries rows={entries} canEdit={canEdit} shared={Boolean(shared)} />
      )}
    </div>
  );
}

function StoresList({
  stores: all,
  market,
  shared,
}: {
  stores: UnifiedStore[];
  market: string | null;
  shared: PrAccess["shared"];
}) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<UnifiedFilters>(
    market ? { ...NO_UNIFIED_FILTERS, market: [market], state: ["Ativa", "Em observação"] } : NO_UNIFIED_FILTERS,
  );
  const [sort, setSort] = useState<UnifiedSort>("mixed");
  const [limit, setLimit] = useState(PAGE);
  const { stores, counts } = useMemo(() => listUnified(all, filters, query, sort), [all, filters, query, sort]);
  const routes = prRoutes(shared?.slug);
  const change = (next: UnifiedFilters) => {
    setFilters(next);
    setLimit(PAGE);
  };

  return (
    <>
      <SearchFilters
        query={query}
        onQuery={(text) => {
          setQuery(text);
          setLimit(PAGE);
        }}
        searchLabel={shared && !shared.showOwners ? "Loja ou empresa" : "Loja, empresa ou dono"}
        groups={UNIFIED_FILTERS.map((key) => ({
          key,
          name: LABEL[key],
          chosen: filters[key],
          options: facetOptions(
            counts[key],
            filters[key],
            (v) => OPTION[v] ?? (key === "market" ? countryName(v) : v),
            { order: ORDER[key], last: [UNKNOWN] },
          ),
          onToggle: (v) => change(toggleChoice(filters, key, v)),
          onClear: () => change({ ...filters, [key]: [] }),
        }))}
        onReset={() => change(NO_UNIFIED_FILTERS)}
      />

      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <p role="status">{plural(stores.length, "loja", "lojas")}</p>
        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as UnifiedSort);
            setLimit(PAGE);
          }}
          aria-label="Ordenar"
          className="min-w-0 cursor-pointer bg-transparent py-1 text-right hover:text-foreground [&>option]:bg-popover [&>option]:text-foreground"
        >
          <option value="mixed">As maiores de cada lado</option>
          <option value="google">Mais anúncios no Google</option>
          <option value="facebook">Mais anúncios no Facebook</option>
          <option value="name">Nome</option>
        </select>
      </div>

      {stores.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {all.length > 0 ? "Nada encontrado. Experimenta tirar um filtro." : "Ainda não há lojas."}
        </p>
      ) : (
        <>
          <table className="hidden w-full table-fixed text-sm lg:table">
            <thead>
              <tr className="text-left text-xs text-muted-foreground [&>th]:px-3 [&>th]:py-2 [&>th]:font-medium">
                <th className="w-[24%]">Loja</th>
                <th className="w-[13%]">Origem</th>
                <th className="w-[13%]">País</th>
                <th className="w-[15%]">Nicho</th>
                <th className="w-[11%] text-right">Anúncios Google</th>
                <th className="w-[12%] text-right">Anúncios Facebook</th>
                <th className="w-[12%]">PR</th>
              </tr>
            </thead>
            <tbody>
              {stores.slice(0, limit).map((s) => (
                <tr key={s.host} className="border-t border-border hover:bg-muted/60 [&>td]:px-3 [&>td]:py-2.5">
                  <td>
                    <Name store={s} routes={routes} />
                  </td>
                  <td>
                    <Sources store={s} routes={routes} />
                  </td>
                  <td className="truncate">{s.countries[0] ? countryName(s.countries[0]) : "—"}</td>
                  <td className="truncate" title={s.niches.join(", ")}>
                    {s.niches.join(", ") || "—"}
                  </td>
                  <td className="text-right tabular-nums">{ads(s.googleAds)}</td>
                  <td className="text-right tabular-nums">{ads(s.facebookAds)}</td>
                  <td className="text-muted-foreground">{pr(s) || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul className="divide-y divide-border lg:hidden">
            {stores.slice(0, limit).map((s) => (
              <li key={s.host} className="space-y-1.5 py-3">
                <div className="flex items-start justify-between gap-3">
                  <Name store={s} routes={routes} />
                  <Sources store={s} routes={routes} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {[
                    s.countries[0] && countryName(s.countries[0]),
                    s.niches.join(", "),
                    s.googleAds !== null && `${plural(s.googleAds, "anúncio", "anúncios")} no Google`,
                    s.facebookAds !== null && `${plural(s.facebookAds, "anúncio", "anúncios")} no Facebook`,
                    pr(s),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ul>

          {stores.length > limit && (
            <div className="text-center">
              <Button variant="secondary" onClick={() => setLimit(limit + PAGE)}>
                Mostrar mais ({(stores.length - limit).toLocaleString("pt-PT")})
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

const ads = (n: number | null) => (n === null ? "—" : n.toLocaleString("pt-PT"));
const pr = (s: UnifiedStore) =>
  [
    s.collections > 0 && plural(s.collections, "coleção", "coleções"),
    s.products > 0 && plural(s.products, "produto", "produtos"),
  ]
    .filter(Boolean)
    .join(", ");

type Routes = ReturnType<typeof prRoutes>;
const openIn = (routes: Routes, side: "google" | "facebook", host: string) =>
  `${routes[side]}?loja=${encodeURIComponent(host)}`;

function Name({ store: s, routes }: { store: UnifiedStore; routes: Routes }) {
  const company = s.companies[0];
  return (
    <div className="min-w-0">
      <p className="flex min-w-0 items-center gap-1.5">
        <Link
          href={openIn(routes, s.facebook ? "facebook" : "google", s.host)}
          prefetch={false}
          className="truncate font-medium text-foreground hover:underline"
        >
          {s.name || s.host}
        </Link>
        <a
          href={`https://${s.host}`}
          target="_blank"
          rel="noreferrer"
          aria-label={`Abrir ${s.host}`}
          className="shrink-0 text-muted-foreground hover:text-foreground"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </p>
      <p className="truncate text-xs text-muted-foreground">
        {[s.name && s.host, company?.name, company?.owner, s.state !== "Ativa" && s.state?.toLowerCase()]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}

function Sources({ store: s, routes }: { store: UnifiedStore; routes: Routes }) {
  const sides = (["google", "facebook"] as const).filter((side) => s[side]);
  return (
    <span className="flex shrink-0 flex-wrap gap-1">
      {sides.map((side) => (
        <Link
          key={side}
          href={openIn(routes, side, s.host)}
          prefetch={false}
          title={`Ver no globo do ${OPTION[side]}`}
          className={cn(
            "rounded-full px-2 py-0.5 text-xs hover:underline",
            side === "google" ? "bg-accent/15 text-foreground" : "bg-sky-400/15 text-sky-300",
          )}
        >
          {OPTION[side]}
        </Link>
      ))}
    </span>
  );
}
