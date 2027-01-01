import { nicheCategories, UNKNOWN } from "@/lib/competitor-search/filters";
import type { MapData } from "@/lib/competitor-search/map-types";
import { facetFilter, type Chosen, type Counts } from "@/lib/facets";
import { buildStores, type FbItem, type FbStoreRow } from "@/lib/research-sheet/view";

/** Lista única: lojas do Google e do Facebook, com os mesmos países, nichos e estados (puro). */

export type UnifiedStore = {
  host: string;
  name: string;
  google: boolean;
  facebook: boolean;
  /** null = não está desse lado, ou ainda não se sabe. */
  googleAds: number | null;
  facebookAds: number | null;
  /** País principal primeiro. */
  countries: string[];
  niches: string[];
  /** Nome e, se for para mostrar, dono. */
  companies: Array<{ name: string; owner: string | null }>;
  collections: number;
  products: number;
  /** Tem uma coleção ou produto ativo a bater o KPI. */
  winning: boolean;
  state: "Ativa" | "Em observação" | "Inativa" | null;
  /** Posição no seu lado, do que tem mais anúncios para o que tem menos. */
  rank: number;
};

const FB_STATE = { winning: "Ativa", active: "Ativa", watch: "Em observação", off: "Inativa" } as const;

export function unifyStores(google: MapData, facebook: { stores: FbStoreRow[]; items: FbItem[] }): UnifiedStore[] {
  const companies = new Map(google.companies.map((c) => [c.id, { name: c.name, owner: c.ownerName }]));
  const out = new Map<string, UnifiedStore>();
  for (const s of google.stores) {
    out.set(s.host, {
      host: s.host,
      name: s.brandName ?? "",
      google: true,
      facebook: false,
      googleAds: s.adsKnown ? s.activeAdCount : null,
      facebookAds: null,
      countries: s.country ? [s.country] : [],
      niches: nicheCategories(s.niche),
      companies: s.companyIds.flatMap((id) => companies.get(id) ?? []),
      collections: 0,
      products: 0,
      winning: false,
      state: s.state === null ? null : s.state === "open" ? "Ativa" : "Inativa",
      rank: 0,
    });
  }
  for (const s of buildStores(facebook.stores, facebook.items)) {
    const both = out.get(s.host);
    const niches = [s.niche, ...s.items.map((i) => i.niche)].flatMap(nicheCategories);
    out.set(s.host, {
      host: s.host,
      name: s.name || both?.name || "",
      google: Boolean(both),
      facebook: true,
      googleAds: both?.googleAds ?? null,
      facebookAds: s.activeAds,
      countries: [...new Set([...s.countries, ...(both?.countries ?? [])])],
      niches: [...new Set([...niches, ...(both?.niches ?? [])])],
      companies: both?.companies ?? [],
      collections: s.items.filter((i) => i.kind === "collection").length,
      products: s.items.filter((i) => i.kind === "product").length,
      winning: s.tone === "winning",
      // A folha é verificada por pessoas: vale mais do que a leitura automática do site
      state: FB_STATE[s.tone],
      rank: 0,
    });
  }
  const all = [...out.values()];
  for (const [side, ads] of [["google", "googleAds"], ["facebook", "facebookAds"]] as const) {
    all
      .filter((s) => s[side])
      .sort((a, b) => (b[ads] ?? -1) - (a[ads] ?? -1) || a.host.localeCompare(b.host))
      .forEach((s, i) => {
        s.rank = s.rank === 0 ? i + 1 : Math.min(s.rank, i + 1);
      });
  }
  return all;
}

export const UNIFIED_FILTERS = ["source", "market", "niche", "pr", "state"] as const;
export type UnifiedFilter = (typeof UNIFIED_FILTERS)[number];
export type UnifiedFilters = Chosen<UnifiedFilter>;
export const NO_UNIFIED_FILTERS: UnifiedFilters = { source: [], market: [], niche: [], pr: [], state: [] };

const orUnknown = (v: string[]) => (v.length ? v : [UNKNOWN]);
const facetsOf = (s: UnifiedStore): Record<UnifiedFilter, string[]> => ({
  source: [
    ...(s.google ? ["google"] : []),
    ...(s.facebook ? ["facebook"] : []),
    ...(s.google && s.facebook ? ["both"] : []),
  ],
  market: orUnknown(s.countries),
  niche: orUnknown(s.niches),
  pr: [
    ...(s.collections ? ["collection"] : []),
    ...(s.products ? ["product"] : []),
    ...(s.collections + s.products === 0 ? ["none"] : []),
  ],
  state: [s.state ?? UNKNOWN],
});

export type UnifiedSort = "mixed" | "google" | "facebook" | "name";

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function listUnified(
  stores: UnifiedStore[],
  filters: UnifiedFilters,
  query: string,
  sort: UnifiedSort,
): { stores: UnifiedStore[]; counts: Counts<UnifiedFilter> } {
  const q = plain(query);
  const searched = q
    ? stores.filter((s) =>
        plain([s.host, s.name, ...s.companies.flatMap((c) => [c.name, c.owner])].filter(Boolean).join(" ")).includes(q),
      )
    : stores;
  const { items, counts } = facetFilter(searched, UNIFIED_FILTERS, filters, facetsOf);
  const off = (s: UnifiedStore) => Number(s.state === "Inativa");
  const byName = (a: UnifiedStore, b: UnifiedStore) => (a.name || a.host).localeCompare(b.name || b.host, "pt");
  const sorted = [...items].sort((a, b) => {
    if (sort === "name") return byName(a, b);
    if (sort === "google") return (b.googleAds ?? -1) - (a.googleAds ?? -1) || byName(a, b);
    if (sort === "facebook") return (b.facebookAds ?? -1) - (a.facebookAds ?? -1) || byName(a, b);
    // O 1.º de cada lado, depois o 2.º de cada lado…: pelo número, o Facebook ficava todo à frente
    return off(a) - off(b) || a.rank - b.rank || byName(a, b);
  });
  return { stores: sorted, counts };
}
