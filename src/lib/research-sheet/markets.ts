import { nicheCategories } from "@/lib/competitor-search/filters";
import type { UnifiedStore } from "@/lib/research-sheet/unified";

/**
 * Onde já há muita gente e onde há espaço, a partir das lojas que a app conhece (puro).
 * É uma estimativa: não mede o mercado inteiro, só o que está nas listas.
 */

/** Milhões de habitantes, valores arredondados. */
const PEOPLE: Record<string, number> = {
  AE: 10, AR: 46, AT: 9.2, AU: 27, BD: 173, BE: 11.8, BG: 6.4, BR: 212, CA: 41, CH: 9, CL: 19.7, CO: 53, CY: 0.95,
  CZ: 10.9, DE: 83.5, DK: 6, EE: 1.4, EG: 107, ES: 49, FI: 5.6, FR: 68.5, GB: 69, GR: 10.4, HK: 7.5, HR: 3.9,
  HU: 9.6, ID: 283, IE: 5.4, IL: 10, IN: 1450, IS: 0.39, IT: 59, JP: 124, KR: 51.7, LT: 2.9, LU: 0.67, LV: 1.9,
  MA: 38, MT: 0.56, MX: 131, MY: 35.5, NL: 18, NO: 5.6, NZ: 5.3, PE: 34, PH: 116, PK: 251, PL: 37.5, PT: 10.7,
  QA: 2.9, RO: 19, RS: 6.6, SA: 35, SE: 10.6, SG: 6, SI: 2.1, SK: 5.4, TH: 71.7, TR: 85.5, TW: 23.4, UA: 37.9,
  US: 340, VN: 101, ZA: 64,
};

/** Com menos lojas do que isto não se tira nenhuma conclusão. */
export const MIN_STORES = 8;
/** …e é preciso saber os anúncios de pelo menos estas para dizer que parte anuncia muito. */
const MIN_KNOWN = 5;
/** Anúncios a partir dos quais uma loja conta como «anuncia muito»: sinal de que está a vender. */
export const STRONG_ADS = { google: 10, facebook: 100 };

export type MarketReading = "crowded" | "opportunity" | "middle" | "few";
export type Market = {
  country: string;
  stores: number;
  google: number;
  facebook: number;
  /** Lojas por milhão de habitantes; null = população desconhecida. */
  density: number | null;
  /** Parte das lojas (com anúncios conhecidos) que anuncia muito; null = sabe-se de poucas. */
  strong: number | null;
  /** Lojas com uma coleção ou produto a bater o KPI. */
  winning: number;
  /** Nichos mais comuns primeiro. */
  niches: string[];
  reading: MarketReading;
};

const isActive = (s: UnifiedStore) => s.state === "Ativa" || s.state === "Em observação";
const isStrong = (s: UnifiedStore) =>
  s.winning || (s.googleAds ?? 0) >= STRONG_ADS.google || (s.facebookAds ?? 0) >= STRONG_ADS.facebook;

function median(values: number[]): number | null {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length === 0 ? null : v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

/** `niche`: só as lojas desse nicho (a comparação passa a ser dentro dele). */
export function readMarkets(stores: UnifiedStore[], niche: string | null = null): Market[] {
  const byCountry = new Map<string, UnifiedStore[]>();
  for (const s of stores) {
    if (!isActive(s) || (niche && !s.niches.includes(niche))) continue;
    for (const c of s.countries) {
      const list = byCountry.get(c);
      if (list) list.push(s);
      else byCountry.set(c, [s]);
    }
  }
  const markets = [...byCountry].map(([country, mine]): Market => {
    const people = PEOPLE[country];
    const known = mine.filter((s) => s.winning || s.googleAds !== null || s.facebookAds !== null);
    const niches = new Map<string, number>();
    for (const n of mine.flatMap((s) => s.niches)) niches.set(n, (niches.get(n) ?? 0) + 1);
    return {
      country,
      stores: mine.length,
      google: mine.filter((s) => s.google).length,
      facebook: mine.filter((s) => s.facebook).length,
      density: people ? mine.length / people : null,
      strong: known.length >= MIN_KNOWN ? known.filter(isStrong).length / known.length : null,
      winning: mine.filter((s) => s.winning).length,
      niches: [...niches].sort((a, b) => b[1] - a[1]).map(([n]) => n).filter((n) => n !== OTHER),
      reading: "few",
    };
  });
  // «Muito» e «pouco» são em relação aos outros mercados da lista
  const enough = markets.filter((m) => m.stores >= MIN_STORES && m.density !== null);
  const density = median(enough.map((m) => m.density!));
  const strong = median(enough.flatMap((m) => (m.strong === null ? [] : [m.strong])));
  for (const m of enough) {
    if (density === null || enough.length < 3) continue;
    if (m.density! >= density * 1.4) m.reading = "crowded";
    else if (m.density! < density && m.strong !== null && strong !== null && m.strong >= strong) m.reading = "opportunity";
    else m.reading = "middle";
  }
  return markets.sort((a, b) => b.stores - a.stores || a.country.localeCompare(b.country));
}

const OTHER = nicheCategories("Geral")[0]!;
