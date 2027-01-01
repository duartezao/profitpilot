import type { MapCompany, MapStore } from "@/lib/competitor-search/map-types";

/** Filtros do mapa (puro, usado no browser). */

export const FILTER_KEYS = ["market", "niche", "campaign", "ads", "hq", "audience", "status", "state"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
/** Vazio = sem filtro; várias opções do mesmo filtro somam-se. */
export type Filters = Record<FilterKey, string[]>;

export const NO_FILTERS: Filters = {
  market: [], niche: [], campaign: [], ads: [], hq: [], audience: [], status: [], state: [],
};

/** Põe ou tira uma opção. Nos anúncios os escalões incluem-se uns aos outros: só fica um. */
export function toggleFilter(filters: Filters, key: FilterKey, value: string): Filters {
  const now = filters[key];
  const next = now.includes(value)
    ? now.filter((v) => v !== value)
    : key === "ads"
      ? [value]
      : [...now, value];
  return { ...filters, [key]: next };
}

/** Valor dos filtros para «não se sabe». */
export const UNKNOWN = "?";
/** Valor do filtro para lojas vistas sem nenhuma campanha. */
export const NO_CAMPAIGN = "-";

const NICHES: Array<[string, RegExp]> = [
  ["Moda", /\bmoda\b|vestuario|roupa interior|malhas|casacos|shapewear|loungewear|streetwear|\bmeias\b/],
  ["Joalharia", /joalh|\bcobre\b|moissanite/],
  ["Calçado", /calcado/],
  ["Malas", /\bmalas\b|\bsacos\b/],
  ["Acessórios", /acessori|chapeu|boina|luvas|relogio/],
  ["Casa", /\bcasa\b|decor|candeeir|ilumina|jardim|cozinha|decanter|texteis/],
  ["Gadgets", /gadget|tecnologia|automovel/],
  ["Presentes e brinquedos", /presente|natal|sazonal|peluche|brinquedo/],
  ["Saúde e bem-estar", /saude|bem-estar|ortopedic|terapeutic/],
  ["Animais", /\bpet\b|animais de estimacao/],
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
  counts: Record<FilterKey, Map<string, number>>;
};

export function applyFilters(
  stores: MapStore[],
  filters: Filters,
  hqByCompany: Map<string, string | null>,
): FilterResult {
  const counts = Object.fromEntries(FILTER_KEYS.map((k) => [k, new Map()])) as FilterResult["counts"];
  const out: MapStore[] = [];
  for (const s of stores) {
    const values = facetValues(s, hqByCompany);
    const failed = FILTER_KEYS.filter((k) => filters[k].length > 0 && !filters[k].some((v) => values[k].includes(v)));
    if (failed.length === 0) out.push(s);
    for (const k of FILTER_KEYS) {
      if (failed.some((f) => f !== k)) continue;
      for (const v of values[k]) counts[k].set(v, (counts[k].get(v) ?? 0) + 1);
    }
  }
  return { stores: out, counts };
}
