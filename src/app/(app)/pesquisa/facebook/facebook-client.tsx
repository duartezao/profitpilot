"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { nicheCategories, UNKNOWN } from "@/lib/competitor-search/filters";
import { countryName } from "@/lib/competitor-search/geo";
import { facetOptions, toggleChoice } from "@/lib/facets";
import type { FacebookData } from "@/lib/research-sheet/data";
import type { SheetState } from "@/lib/research-sheet/sync";
import {
  AD_STEPS,
  buildStores,
  FB_FILTERS,
  filterFacebook,
  NO_FB_FILTERS,
  VISIT_STEPS,
  type FbFilter,
  type FbFilters,
  type FbItem,
  type FbStore,
} from "@/lib/research-sheet/view";
import { SearchFilters } from "../filter-pills";
import { DetailHeader } from "../mapa/company-detail";
import { plural, shortDate } from "../mapa/format";
import { Fact, Legend, ListRow, Out, Stat, Tab } from "../mapa/parts";
import { PrHeader, type PrAccess } from "../pr-header";
import { SheetStatus } from "../sheet-status";

const FacebookGlobe = dynamic(() => import("./facebook-globe"), {
  ssr: false,
  loading: () => (
    <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">A carregar o globo…</p>
  ),
});

const LABEL: Record<FbFilter, string> = {
  market: "País",
  niche: "Nicho",
  kpi: "KPI",
  pr: "PR",
  ads: "Anúncios",
  visits: "Visitas",
  state: "Estado",
  model: "Modelo",
};
const PR: Record<string, string> = { collection: "Com coleções", product: "Com produtos", none: "Sem PR" };
const SINGLE: FbFilter[] = ["ads", "visits"];
const ORDER: Partial<Record<FbFilter, string[]>> = {
  pr: ["collection", "product", "none"],
  ads: [...AD_STEPS.map(String), "0", UNKNOWN],
  visits: [...VISIT_STEPS.map(String), "0", UNKNOWN],
};

function optionLabel(key: FbFilter, value: string): string {
  if (value === UNKNOWN) return "Por saber";
  if (key === "market") return countryName(value);
  if (key === "pr") return PR[value] ?? value;
  if (key === "ads" || key === "visits") {
    const what = key === "ads" ? "anúncios" : "visitas";
    if (value === "0") return `Sem ${what}`;
    return value === "1" ? `Com ${what}` : `${Number(value).toLocaleString("pt-PT")} ou mais`;
  }
  if (key === "model") return value === "DROP" ? "Drop" : value === "BRAND" ? "Marca" : "Dúvida";
  return value;
}

const compact = (n: number) =>
  new Intl.NumberFormat("pt-PT", { notation: "compact", maximumFractionDigits: 1 }).format(n);

type View = "stores" | "collection" | "product";
type Sort = "ads" | "visits" | "reach" | "recent" | "name";
/** Linhas de cada vez: a lista completa tem centenas. */
const PAGE = 100;

export function FacebookClient({
  data,
  sheet,
  canLink,
  initialHost,
  share,
  shared,
}: PrAccess & {
  data: FacebookData;
  sheet: SheetState | null;
  canLink: boolean;
  /** Loja aberta a partir da lista. */
  initialHost: string | null;
}) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<FbFilters>(NO_FB_FILTERS);
  const [view, setView] = useState<View>("stores");
  const [storeSort, setStoreSort] = useState<Sort>("ads");
  const [itemSort, setItemSort] = useState<Sort>("reach");
  const [selectedHost, setSelectedHost] = useState<string | null>(initialHost);

  const all = useMemo(() => buildStores(data.stores, data.items), [data]);
  const { stores, items, counts } = useMemo(() => filterFacebook(all, filters, query), [all, filters, query]);
  const selected = all.find((s) => s.host === selectedHost) ?? null;
  // A loja aberta fica no globo mesmo que os filtros já não a incluam
  const onGlobe = useMemo(
    () => (selected && !stores.includes(selected) ? [...stores, selected] : stores),
    [stores, selected],
  );
  const collections = items.filter((i) => i.kind === "collection");
  const products = items.filter((i) => i.kind === "product");
  const countries = new Set(stores.flatMap((s) => s.countries.slice(0, 1))).size;
  const sort = view === "stores" ? storeSort : itemSort;
  const empty = all.length === 0;

  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      <PrHeader
        active="facebook"
        share={share}
        shared={shared}
        status={!shared && <SheetStatus sheet={sheet} canLink={canLink} />}
      />

      {!empty && (
        <SearchFilters
          query={query}
          onQuery={setQuery}
          searchLabel="Loja, coleção ou produto"
          groups={FB_FILTERS.map((key) => ({
            key,
            name: LABEL[key],
            chosen: filters[key],
            options: facetOptions(counts[key], filters[key], (v) => optionLabel(key, v), {
              order: ORDER[key],
              last: [UNKNOWN],
            }),
            onToggle: (v) => setFilters(toggleChoice(filters, key, v, SINGLE.includes(key))),
            onClear: () => setFilters({ ...filters, [key]: [] }),
          }))}
          onReset={() => setFilters(NO_FB_FILTERS)}
        />
      )}

      <div className="grid min-w-0 gap-x-8 gap-y-6 xl:h-[max(480px,calc(100dvh-17.5rem))] xl:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Globo" className="flex min-w-0 flex-col gap-4 xl:relative xl:block">
          <dl className="grid grid-cols-4 gap-3 xl:pointer-events-none xl:absolute xl:left-0 xl:top-2 xl:z-10 xl:grid-cols-1 xl:gap-6">
            <Stat label={stores.length === 1 ? "Loja" : "Lojas"} value={stores.length} />
            <Stat label={collections.length === 1 ? "Coleção" : "Coleções"} value={collections.length} />
            <Stat label={products.length === 1 ? "Produto" : "Produtos"} value={products.length} />
            <Stat label={countries === 1 ? "País" : "Países"} value={countries} />
          </dl>
          <div className="relative h-[340px] sm:h-[460px] xl:absolute xl:inset-0 xl:h-auto">
            <FacebookGlobe stores={onGlobe} selected={selected?.host ?? null} onSelect={setSelectedHost} />
            {stores.length === 0 && (
              <p className="pointer-events-none absolute inset-x-4 bottom-10 text-center text-sm text-muted-foreground">
                {empty ? "Ainda não há lojas." : "Nenhuma loja com estes filtros."}
              </p>
            )}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground xl:pointer-events-none xl:absolute xl:bottom-0 xl:left-0">
            <Legend className="bg-positive" label="Com PR a bater o KPI" />
            <Legend className="bg-accent" label="Ativa" />
            <Legend className="bg-warning" label="Em observação" />
            <Legend className="bg-chart-neutral" label="Inativa" />
          </ul>
        </section>

        <aside aria-label="Lista" className="flex h-[560px] min-h-0 min-w-0 flex-col xl:h-auto">
          {selected ? (
            <StoreDetail key={selected.host} store={selected} onBack={() => setSelectedHost(null)} />
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 px-3 pb-2">
                <div role="group" aria-label="Ver por" className="flex gap-3.5">
                  <Tab active={view === "stores"} onClick={() => setView("stores")}>
                    Lojas
                  </Tab>
                  <Tab active={view === "collection"} onClick={() => setView("collection")}>
                    Coleções
                  </Tab>
                  <Tab active={view === "product"} onClick={() => setView("product")}>
                    Produtos
                  </Tab>
                </div>
                <select
                  value={sort}
                  onChange={(e) => (view === "stores" ? setStoreSort : setItemSort)(e.target.value as Sort)}
                  aria-label="Ordenar"
                  className="min-w-0 cursor-pointer bg-transparent py-1 text-right text-xs text-muted-foreground hover:text-foreground [&>option]:bg-popover [&>option]:text-foreground"
                >
                  {view === "stores" ? (
                    <>
                      <option value="ads">Anúncios</option>
                      <option value="visits">Visitas</option>
                    </>
                  ) : (
                    <>
                      <option value="reach">Reach</option>
                      <option value="recent">Recentes</option>
                    </>
                  )}
                  <option value="name">Nome</option>
                </select>
              </div>
              <List
                key={`${view}-${sort}-${query}-${JSON.stringify(filters)}`}
                stores={view === "stores" ? stores : null}
                items={view === "collection" ? collections : products}
                sort={sort}
                onOpen={setSelectedHost}
              />
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

const OFF_LAST = (s: FbStore) => (s.tone === "off" ? 1 : 0);

function List({
  stores,
  items,
  sort,
  onOpen,
}: {
  stores: FbStore[] | null;
  items: FbItem[];
  sort: Sort;
  onOpen: (host: string) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const total = stores?.length ?? items.length;
  if (total === 0) return <p className="p-4 text-sm text-muted-foreground">Nada encontrado.</p>;
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto pr-1">
      {stores
        ? [...stores]
            .sort(
              (a, b) =>
                OFF_LAST(a) - OFF_LAST(b) ||
                (sort === "ads" ? (b.activeAds ?? -1) - (a.activeAds ?? -1) : 0) ||
                (sort === "visits" ? (b.monthlyVisits ?? -1) - (a.monthlyVisits ?? -1) : 0) ||
                (a.name || a.host).localeCompare(b.name || b.host, "pt"),
            )
            .slice(0, shown)
            .map((s) => (
              <ListRow
                key={s.host}
                title={s.name || s.host}
                subtitle={[s.countries[0] ? countryName(s.countries[0]) : s.market, nicheCategories(s.niche).join(", "), s.tone === "off" && s.state]
                  .filter(Boolean)
                  .join(" · ")}
                value={
                  sort === "visits"
                    ? s.monthlyVisits !== null
                      ? `${compact(s.monthlyVisits)} visitas`
                      : null
                    : s.activeAds !== null
                      ? plural(s.activeAds, "anúncio", "anúncios")
                      : null
                }
                detail={s.items.length > 0 ? `${s.items.length} PR` : null}
                onClick={() => onOpen(s.host)}
              />
            ))
        : [...items]
            .sort(
              (a, b) =>
                Number(b.active) - Number(a.active) ||
                (sort === "reach" ? (b.reach ?? -1) - (a.reach ?? -1) : 0) ||
                (sort === "recent" ? b.foundAt.localeCompare(a.foundAt) : 0) ||
                a.name.localeCompare(b.name, "pt"),
            )
            .slice(0, shown)
            .map((i) => (
              <ListRow
                key={i.id}
                title={i.name}
                subtitle={[i.host, i.market, !i.active && "inativa"].filter(Boolean).join(" · ")}
                value={i.reach !== null ? compact(i.reach) : null}
                detail={i.kpi === "Validar à mão" ? null : i.kpi}
                onClick={() => onOpen(i.host)}
              />
            ))}
      {total > shown && (
        <li>
          <button
            type="button"
            onClick={() => setShown(shown + PAGE)}
            className="w-full rounded-[10px] px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Mostrar mais ({total - shown})
          </button>
        </li>
      )}
    </ul>
  );
}

function StoreDetail({ store: s, onBack }: { store: FbStore; onBack: () => void }) {
  const number = (n: number | null) => (n === null ? null : n.toLocaleString("pt-PT"));
  const facts: Array<[string, string | null]> = [
    ["Estado", s.state || (s.listed ? null : "Ainda não está no separador LOJAS")],
    ["Nicho", s.niche],
    ["Modelo", s.model && optionLabel("model", s.model)],
    ["Anúncios", number(s.activeAds)],
    ["Visitas/mês", number(s.monthlyVisits)],
    ["Produtos", number(s.productCount)],
    ["Idade", s.age],
    ["Melhor categoria", s.bestCategory],
    ["Preços", s.priceRange],
    ["Sinais", s.signals],
    ["Verificada", shortDate(s.checkedAt)],
  ];
  const groups = [
    ["Coleções", s.items.filter((i) => i.kind === "collection")],
    ["Produtos", s.items.filter((i) => i.kind === "product")],
  ] as const;
  return (
    <>
      <DetailHeader
        title={s.name || s.host}
        subtitle={
          <p>
            {[s.name && s.host, s.countries.map(countryName).join(", ") || s.market].filter(Boolean).join(" · ")}
          </p>
        }
        onBack={onBack}
      />
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pb-3 text-xs text-muted-foreground">
        <div className="flex flex-wrap gap-x-3 gap-y-1.5">
          <Out href={`https://${s.host}`}>Abrir loja</Out>
          <Out
            href={`https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&search_type=keyword_unordered&q=${encodeURIComponent(s.host)}`}
          >
            Ver anúncios
          </Out>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {facts.map(([label, value]) => value && <Fact key={label} label={label}>{value}</Fact>)}
        </dl>
        {groups.map(
          ([title, list]) =>
            list.length > 0 && (
              <section key={title}>
                <h3 className="pb-2 text-sm font-semibold text-foreground">{title}</h3>
                <ul className="space-y-4">
                  {list.map((i) => (
                    <ItemCard key={i.id} item={i} />
                  ))}
                </ul>
              </section>
            ),
        )}
        {s.notes && <p className="break-words">{s.notes}</p>}
      </div>
    </>
  );
}

function ItemCard({ item: i }: { item: FbItem }) {
  const ratio =
    i.kpiRatio === null ? "" : i.kpiRatio > 10 ? " (mais de 10×)" : ` (${Math.round(i.kpiRatio * 100)}%)`;
  return (
    <li className="space-y-1.5">
      <p className="text-sm font-medium text-foreground">{i.name}</p>
      <p>{[i.ref, i.market, i.status, !i.active && "já não está ativa"].filter(Boolean).join(" · ")}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {i.reach !== null && <Fact label="Reach">{i.reach.toLocaleString("pt-PT")}</Fact>}
        {i.activeDays !== null && <Fact label="Dias ativos">{i.activeDays.toLocaleString("pt-PT")}</Fact>}
        {i.kpi && <Fact label="KPI">{i.kpi + ratio}</Fact>}
        {i.price !== null && <Fact label="Preço">{i.price.toLocaleString("pt-PT")} €</Fact>}
        {i.trend && <Fact label="Google Trends">{i.trend}</Fact>}
        {i.targetStore && <Fact label="Para a loja">{i.targetStore}</Fact>}
      </dl>
      <div className="flex flex-wrap gap-x-3 gap-y-1.5">
        <Out href={i.link}>{i.kind === "collection" ? "Abrir coleção" : "Abrir produto"}</Out>
        <Out href={i.adLink}>Ver anúncio</Out>
      </div>
    </li>
  );
}
