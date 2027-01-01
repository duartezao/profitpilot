import { UNKNOWN } from "@/lib/competitor-search/filters";
import { facetFilter, type Chosen, type Counts } from "@/lib/facets";
import type { ResearchStatus } from "@/lib/research-types";

/** Facebook Competitors: lojas e PR da folha, prontos a mostrar (puro, usado no browser). */

export type FbItem = {
  id: string;
  ref: string;
  kind: "product" | "collection";
  name: string;
  host: string;
  link: string;
  adLink: string;
  reach: number | null;
  activeDays: number | null;
  storeAds: number | null;
  monthlyVisits: number | null;
  market: string;
  niche: string;
  model: string;
  kpi: string;
  kpiRatio: number | null;
  status: string;
  active: boolean;
  trend: string;
  price: number | null;
  targetStore: string;
  foundAt: string;
};

/** Linha de LOJAS. */
export type FbStoreRow = {
  host: string;
  name: string;
  market: string;
  niche: string;
  model: string;
  signals: string;
  productCount: number | null;
  activeAds: number | null;
  monthlyVisits: number | null;
  age: string;
  bestCategory: string;
  priceRange: string;
  state: string;
  checkedAt: string | null;
  notes: string;
};

export type FbStore = FbStoreRow & {
  /** false = tem coleções ou produtos na folha, mas não está em LOJAS. */
  listed: boolean;
  /** País principal primeiro. */
  countries: string[];
  items: FbItem[];
  tone: FbTone;
};

export type FbTone = "winning" | "active" | "watch" | "off";

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Estado da folha → um dos cinco da app. */
export function appStatus(sheetStatus: string): ResearchStatus {
  const s = plain(sheetStatus);
  if (/winner/.test(s)) return "winner";
  if (/inativa|inactiva|morta/.test(s)) return "rejected";
  if (/criativos|testada|teste/.test(s)) return "testing";
  return /observacao|validada|proposta/.test(s) ? "shortlist" : "new";
}

/** «A BATER» → «A bater». */
export function kpiLabel(text: string): string {
  const t = text.trim().toLowerCase();
  return t && t[0]!.toUpperCase() + t.slice(1);
}

/** A folha escreve «Activa» e «Ativa». */
export function storeState(text: string): string {
  const t = text.trim();
  if (/^activa$/i.test(t)) return "Ativa";
  return /^inactiva$/i.test(t) ? "Inativa" : t;
}

const ISO: Record<string, string> = { UK: "GB", FIN: "FI" };
const NOT_A_COUNTRY = new Set(["EU"]);

/** «Multi (DE/NL/UK)» → DE, NL, GB. */
export function marketCountries(market: string): string[] {
  const codes = market.match(/\b[A-Z]{2,3}\b/g) ?? [];
  return [...new Set(codes.map((c) => ISO[c] ?? c))].filter((c) => c.length === 2 && !NOT_A_COUNTRY.has(c));
}

const NICHES: Array<[string, RegExp]> = [
  ["General Fashion", /fashion|\bmoda\b|sportswear/],
  ["Joalharia", /joalh/],
  ["Home & Decor", /home & decor|\bcasa\b/],
  ["Quilted Bags & Home", /quilted/],
  ["Calçado", /calcado/],
  ["Malas", /\bmalas\b/],
  ["Acessórios", /^acessorios/],
  ["Beleza", /beleza/],
  ["Saúde", /saude|suplement|wellness/],
  ["Animais", /\bpets?\b|anima/],
];

/** «Home & Decor / General Fashion» → os dois. */
export function niches(niche: string): string[] {
  const t = plain(niche);
  if (!t) return [];
  const found = NICHES.filter(([, re]) => re.test(t)).map(([label]) => label);
  return found.length ? found : ["Outros"];
}

const WINNING = "A bater";

export function buildStores(rows: FbStoreRow[], items: FbItem[]): FbStore[] {
  const byHost = new Map<string, FbItem[]>();
  for (const i of items) {
    if (!i.host) continue;
    const list = byHost.get(i.host);
    if (list) list.push(i);
    else byHost.set(i.host, [i]);
  }
  const make = (row: FbStoreRow, listed: boolean): FbStore => {
    const mine = (byHost.get(row.host) ?? []).sort(
      (a, b) => Number(b.active) - Number(a.active) || (b.reach ?? 0) - (a.reach ?? 0),
    );
    const state = storeState(row.state);
    const off = /^(inativa|excluida)$/.test(plain(state)) || (!listed && !mine.some((i) => i.active));
    const tone: FbTone = off
      ? "off"
      : mine.some((i) => i.active && i.kpi === WINNING)
        ? "winning"
        : /^(observacao|vigiar)$/.test(plain(state))
          ? "watch"
          : "active";
    return {
      ...row,
      state,
      listed,
      countries: [...new Set([row.market, ...mine.map((i) => i.market)].flatMap(marketCountries))],
      items: mine,
      tone,
    };
  };
  const known = new Set(rows.map((r) => r.host));
  const unlisted = [...byHost].filter(([host]) => !known.has(host)).map(([host, mine]) => {
    const i = mine[0]!;
    return make(
      {
        host, name: "", market: i.market, niche: i.niche, model: i.model, signals: "", productCount: null,
        activeAds: i.storeAds, monthlyVisits: i.monthlyVisits, age: "", bestCategory: "", priceRange: "",
        state: "", checkedAt: null, notes: "",
      },
      false,
    );
  });
  return [...rows.map((r) => make(r, true)), ...unlisted];
}

export const FB_FILTERS = ["market", "niche", "kpi", "pr", "ads", "visits", "state", "model"] as const;
export type FbFilter = (typeof FB_FILTERS)[number];
export type FbFilters = Chosen<FbFilter>;
export const NO_FB_FILTERS: FbFilters = {
  market: [], niche: [], kpi: [], pr: [], ads: [], visits: [], state: [], model: [],
};

const orUnknown = (v: string[]) => (v.length ? v : [UNKNOWN]);
/** Escalões cumulativos: com 120 anúncios conta em 1, 50 e 100. */
const levels = (n: number | null, steps: number[]) =>
  n === null ? [UNKNOWN] : n === 0 ? ["0"] : steps.filter((s) => n >= s).map(String);

export const AD_STEPS = [1, 50, 100, 500];
export const VISIT_STEPS = [1, 10_000, 50_000, 200_000];

function facetsOf(s: FbStore): Record<FbFilter, string[]> {
  const live = s.items.filter((i) => i.active);
  return {
    market: orUnknown(s.countries),
    niche: orUnknown([...new Set([s.niche, ...s.items.map((i) => i.niche)].flatMap(niches))]),
    kpi: orUnknown([...new Set(live.map((i) => i.kpi).filter(Boolean))]),
    pr: [
      ...(s.items.some((i) => i.kind === "collection") ? ["collection"] : []),
      ...(s.items.some((i) => i.kind === "product") ? ["product"] : []),
      ...(s.items.length === 0 ? ["none"] : []),
    ],
    ads: levels(s.activeAds, AD_STEPS),
    visits: levels(s.monthlyVisits, VISIT_STEPS),
    state: [s.state || UNKNOWN],
    model: [s.model || UNKNOWN],
  };
}

const matches = (query: string, ...texts: string[]) => plain(texts.join(" ")).includes(query);

export function filterFacebook(
  stores: FbStore[],
  filters: FbFilters,
  query: string,
): { stores: FbStore[]; items: FbItem[]; counts: Counts<FbFilter> } {
  const q = plain(query);
  const byStore = (s: FbStore) => !q || matches(q, s.host, s.name);
  const byItem = (i: FbItem) => matches(q, i.ref, i.name);
  const searched = stores.filter((s) => byStore(s) || s.items.some(byItem));
  const { items: kept, counts } = facetFilter(searched, FB_FILTERS, filters, facetsOf);
  // Uma loja pode passar por uma só coleção: as outras dela não entram na lista
  const items = kept.flatMap((s) =>
    s.items.filter(
      (i) =>
        (byStore(s) || byItem(i)) &&
        (!filters.market.length || orUnknown(marketCountries(i.market)).some((c) => filters.market.includes(c))) &&
        (!filters.niche.length || orUnknown(niches(i.niche)).some((n) => filters.niche.includes(n))) &&
        (!filters.kpi.length || (i.active && filters.kpi.includes(i.kpi || UNKNOWN))),
    ),
  );
  return { stores: kept, items, counts };
}
