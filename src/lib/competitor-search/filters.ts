import { facetFilter, toggleChoice, type Chosen, type Counts } from "@/lib/facets";
import type { MapCompany, MapStore } from "@/lib/competitor-search/map-types";

/** Filtros do mapa (puro, usado no browser). */

export const FILTER_KEYS = ["market", "niche", "campaign", "ads", "hq", "audience", "status", "state"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type Filters = Chosen<FilterKey>;

export const NO_FILTERS: Filters = {
  market: [], niche: [], campaign: [], ads: [], hq: [], audience: [], status: [], state: [],
};

/** Põe ou tira uma opção. Nos anúncios os escalões incluem-se uns aos outros: só fica um. */
export function toggleFilter(filters: Filters, key: FilterKey, value: string): Filters {
  return toggleChoice(filters, key, value, key === "ads");
}

/** Valor dos filtros para «não se sabe». */
export const UNKNOWN = "?";
/** Valor do filtro para lojas vistas sem nenhuma campanha. */
export const NO_CAMPAIGN = "-";

/** Os mesmos nichos para o Google (em português) e para a folha do Facebook (meio inglês). */
const NICHES: Array<[string, RegExp]> = [
  ["Moda", /\bmoda\b|fashion|sportswear|vestuario|roupa interior|malhas|casacos|shapewear|loungewear|streetwear|\bmeias\b/],
  ["Joalharia", /joalh|\bcobre\b|moissanite/],
  ["Calçado", /calcado/],
  ["Malas", /\bmalas\b|\bsacos\b|\bbags\b/],
  ["Acessórios", /acessori|chapeu|boina|luvas|relogio/],
  ["Casa", /\bcasa\b|\bhome\b|decor|candeeir|ilumina|jardim|cozinha|decanter|texteis/],
  ["Gadgets", /gadget|tecnologia|eletronica|\btech\b|automovel/],
  ["Presentes e brinquedos", /presente|\bkids\b|natal|sazonal|peluche|brinquedo/],
  ["Beleza", /beleza|cosmetic|skincare/],
  ["Saúde e bem-estar", /saude|suplement|wellness|bem-estar|ortopedic|terapeutic/],
  ["Animais", /\bpets?\b|animais de estimacao|^animais\b/],
];

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Procura no nome da empresa e no dono, sem ligar a acentos nem maiúsculas. */
export function companyMatches(company: Pick<MapCompany, "name" | "ownerName">, query: string): boolean {
  return plain(`${company.name} ${company.ownerName ?? ""}`).includes(plain(query.trim()));
}

/** «Moda & Calçado (Mulher)» → Moda, Calçado. Uma loja pode ter vários. */
export function nicheCategories(niche: string | null): string[] {
  const text = plain(niche ?? "").replace(/por confirmar|\(\s*\)/g, "").trim();
  if (!text) return [];
  const found = NICHES.filter(([, re]) => re.test(text)).map(([label]) => label);
  return found.length ? found : ["Outros"];
}

export function nicheAudiences(niche: string | null): string[] {
  const text = plain(niche ?? "");
  return [/\bmulher\b/.test(text) && "Mulher", /\bhomem\b/.test(text) && "Homem"].filter(
    (x): x is string => Boolean(x),
  );
}

/** Escalões de anúncios que uma loja cumpre (cumulativos). */
function adLevels(s: MapStore): string[] {
  if (!s.adsKnown) return [];
  if (s.activeAdCount === 0) return ["0"];
  return ["1", "10", "50"].filter((min) => s.activeAdCount >= Number(min));
}

/** Valores de uma loja em cada filtro. */
export function facetValues(s: MapStore, hqByCompany: Map<string, string | null>): Record<FilterKey, string[]> {
  const orUnknown = (v: string[]) => (v.length ? v : [UNKNOWN]);
  const one = (v: string | null) => [v ?? UNKNOWN];
  return {
    market: one(s.country),
    hq: orUnknown([...new Set(s.companyIds.flatMap((id) => hqByCompany.get(id) ?? []))]),
    niche: orUnknown(nicheCategories(s.niche)),
    audience: orUnknown(nicheAudiences(s.niche)),
    campaign: s.campaigns === null ? [UNKNOWN] : s.campaigns.length ? s.campaigns : [NO_CAMPAIGN],
    ads: orUnknown(adLevels(s)),
    status: [s.status],
    state: one(s.state),
  };
}

export type FilterResult = {
  stores: MapStore[];
  /** Lojas por opção, contando já os outros filtros escolhidos. */
  counts: Counts<FilterKey>;
};

export function applyFilters(
  stores: MapStore[],
  filters: Filters,
  hqByCompany: Map<string, string | null>,
): FilterResult {
  const { items, counts } = facetFilter(stores, FILTER_KEYS, filters, (s) => facetValues(s, hqByCompany));
  return { stores: items, counts };
}
