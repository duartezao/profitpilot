/**
 * Mercado de cada loja e sede da empresa.
 * Módulo puro (sem rede nem BD).
 */
import { findNamePositions, splitLegalForm } from "@/lib/competitor-search/legal-names";

/** `list` = país dado pela equipa; uma nova leitura do site não o muda. */
export type MarketSource = "tld" | "language" | "currency" | "shop_country" | "city" | "list";

/** Só ccTLDs usados como país (.io, .co, .me, .ai… são genéricos na prática). */
const TLD_COUNTRY: Record<string, string> = {
  de: "DE", at: "AT", ch: "CH", nl: "NL", be: "BE", lu: "LU", fr: "FR", it: "IT", es: "ES", pt: "PT",
  uk: "GB", ie: "IE", pl: "PL", cz: "CZ", sk: "SK", hu: "HU", ro: "RO", bg: "BG", gr: "GR", hr: "HR",
  si: "SI", rs: "RS", se: "SE", dk: "DK", no: "NO", fi: "FI", is: "IS", ee: "EE", lv: "LV", lt: "LT",
  us: "US", ca: "CA", mx: "MX", br: "BR", ar: "AR", cl: "CL", au: "AU", nz: "NZ", jp: "JP", kr: "KR",
  sg: "SG", my: "MY", th: "TH", ph: "PH", id: "ID", vn: "VN", in: "IN", hk: "HK", ae: "AE", sa: "SA",
  il: "IL", tr: "TR", za: "ZA", ua: "UA",
};

const LANGUAGE_COUNTRY: Record<string, string> = {
  de: "DE", nl: "NL", fr: "FR", it: "IT", es: "ES", pt: "PT", pl: "PL", cs: "CZ", sk: "SK", hu: "HU",
  ro: "RO", bg: "BG", el: "GR", hr: "HR", sl: "SI", sr: "RS", sv: "SE", da: "DK", nb: "NO", nn: "NO",
  no: "NO", fi: "FI", is: "IS", et: "EE", lv: "LV", lt: "LT", ja: "JP", ko: "KR", th: "TH", vi: "VN",
  id: "ID", ms: "MY", tr: "TR", he: "IL", uk: "UA",
};

const CURRENCY_COUNTRY: Record<string, string> = {
  GBP: "GB", USD: "US", CAD: "CA", AUD: "AU", NZD: "NZ", CHF: "CH", SEK: "SE", DKK: "DK", NOK: "NO",
  PLN: "PL", CZK: "CZ", HUF: "HU", RON: "RO", BGN: "BG", JPY: "JP", KRW: "KR", SGD: "SG", MYR: "MY",
  THB: "TH", INR: "IN", HKD: "HK", AED: "AE", SAR: "SA", ILS: "IL", TRY: "TR", ZAR: "ZA", BRL: "BR",
  MXN: "MX", UAH: "UA",
};

const KNOWN_COUNTRIES = new Set([
  ...Object.values(TLD_COUNTRY),
  ...Object.values(LANGUAGE_COUNTRY),
  ...Object.values(CURRENCY_COUNTRY),
  "CN", "MT", "CY",
]);

/** Países onde a mesma língua vende; o primeiro é o que se assume sem mais indícios. */
const SPOKEN_IN: Record<string, string[]> = {
  de: ["DE", "AT", "CH"], nl: ["NL", "BE"], fr: ["FR", "BE", "CH", "CA"], it: ["IT", "CH"],
  es: ["ES", "MX", "AR", "CL"], pt: ["PT", "BR"],
  en: ["IE", "GB", "US", "CA", "AU", "NZ", "SG", "ZA", "IN"],
};
/** Países do euro que partilham a língua com um vizinho maior: a cidade no nome da loja desempata. */
const EURO_CITIES: Record<string, string[]> = {
  AT: ["wien", "vienna", "salzburg", "innsbruck", "graz"],
  BE: ["bruxelles", "brussel", "brussels", "bruges", "brugge", "antwerpen", "antwerp", "liege", "namur"],
  IE: ["dublin", "galway", "cork", "limerick", "kilkenny"],
};

function cityCountry(host: string, lang: string): string | null {
  const words = host.split(".")[0]!.split("-");
  for (const [country, cities] of Object.entries(EURO_CITIES)) {
    if (!SPOKEN_IN[lang]?.includes(country)) continue;
    if (cities.some((c) => words.some((w) => w.startsWith(c) || w.endsWith(c)))) return country;
  }
  return null;
}

/** Fim do domínio → língua (com a moeda e a cidade a desempatar) → moeda → país da loja. */
export function resolveMarket(input: {
  host: string;
  lang?: string | null;
  currency?: string | null;
  shopCountry?: string | null;
}): { country: string; source: MarketSource } | null {
  const tld = input.host.split(".").pop()?.toLowerCase() ?? "";
  const byTld = TLD_COUNTRY[tld];
  if (byTld) return { country: byTld, source: "tld" };

  const currency = input.currency?.trim().toUpperCase() ?? "";
  const [lang, region] = (input.lang ?? "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-")
    .split("-");
  if (lang) {
    // «en-US» é o valor por defeito de muitos temas — não prova nada
    const reg = region?.toUpperCase();
    if (reg && KNOWN_COUNTRIES.has(reg) && !(lang === "en" && reg === "US")) {
      return { country: reg, source: "language" };
    }
    // Língua de vários países (es + MXN = México): a moeda desempata; no euro, a cidade
    const money = CURRENCY_COUNTRY[currency];
    if (money && SPOKEN_IN[lang]?.includes(money)) return { country: money, source: "currency" };
    const city = !currency || currency === "EUR" ? cityCountry(input.host, lang) : null;
    if (city) return { country: city, source: "city" };
    const byLang = LANGUAGE_COUNTRY[lang];
    if (byLang) return { country: byLang, source: "language" };
  }

  const byCurrency = CURRENCY_COUNTRY[currency];
  if (byCurrency) return { country: byCurrency, source: "currency" };

  const shop = input.shopCountry?.trim().toUpperCase();
  // É a morada do vendedor: só vale como mercado se lá se falar a língua da loja e, em euros, for a Irlanda
  const sells = !lang || (SPOKEN_IN[lang]?.includes(shop ?? "") && (currency !== "EUR" || shop === "IE"));
  if (shop && /^[A-Z]{2}$/.test(shop) && sells) {
    return { country: shop, source: "shop_country" };
  }
  return null;
}

export const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho",
  IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina",
  ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia",
  WI: "Wisconsin", WY: "Wyoming", DC: "District of Columbia",
};

/** Nomes que também são cidades/marcas/países — só contam com código postal. */
const AMBIGUOUS_STATES = new Set(["New York", "Georgia", "Washington", "Virginia"]);

const COUNTRY_NAMES: Array<[RegExp, string]> = [
  [/\b(?:Hong Kong|Hongkong|Kowloon)\b/i, "HK"],
  [/\b(?:United Kingdom|England|Scotland|Wales|Northern Ireland|Großbritannien|Vereinigtes Königreich|Royaume-Uni|Reino Unido|Regno Unito|Verenigd Koninkrijk)\b/i, "GB"],
  [/\b(?:Ireland|Irland|Ierland|Irlande|Irlanda)\b/i, "IE"],
  [/\b(?:Germany|Deutschland|Duitsland|Allemagne|Alemania|Alemanha|Germania)\b/i, "DE"],
  [/\b(?:Austria|Österreich|Oostenrijk|Autriche)\b/i, "AT"],
  [/\b(?:Switzerland|Schweiz|Suisse|Svizzera|Zwitserland|Suiza)\b/i, "CH"],
  [/\b(?:Netherlands|Nederland|Niederlande|Pays-Bas|Países Bajos|Países Baixos|Paesi Bassi)\b/i, "NL"],
  [/\b(?:Belgium|België|Belgique|Belgien|Bélgica|Belgio)\b/i, "BE"],
  [/\b(?:France|Frankreich|Frankrijk|Francia|França)\b/i, "FR"],
  [/\b(?:Spain|España|Spanien|Spanje|Espagne|Espanha|Spagna)\b/i, "ES"],
  [/\bPortugal\b/i, "PT"],
  [/\b(?:Italy|Italia|Italien|Italië|Italie|Itália)\b/i, "IT"],
  [/\b(?:Poland|Polska|Polen|Pologne|Polonia)\b/i, "PL"],
  [/\b(?:Czech Republic|Czechia|Česká republika|Tschechien)\b/i, "CZ"],
  [/\b(?:Denmark|Danmark|Dänemark)\b/i, "DK"],
  [/\b(?:Sweden|Sverige|Schweden)\b/i, "SE"],
  [/\b(?:Norway|Norge|Norwegen)\b/i, "NO"],
  [/\b(?:Finland|Suomi|Finnland)\b/i, "FI"],
  [/\b(?:Estonia|Eesti|Estland)\b/i, "EE"],
  [/\b(?:Lithuania|Lietuva|Litauen)\b/i, "LT"],
  [/\b(?:Latvia|Latvija|Lettland)\b/i, "LV"],
  [/\b(?:Romania|România|Rumänien)\b/i, "RO"],
  [/\b(?:Bulgaria|Bulgarien)\b/i, "BG"],
  [/\b(?:Hungary|Magyarország|Ungarn)\b/i, "HU"],
  [/\b(?:Cyprus|Zypern)\b/i, "CY"],
  [/\bMalta\b/i, "MT"],
  [/\b(?:United Arab Emirates|Dubai|Abu Dhabi)\b/i, "AE"],
  [/\bSingapore\b/i, "SG"],
  [/\b(?:Shenzhen|Guangzhou|Guangdong|Zhejiang|Shanghai|P\.?R\.? China|China)\b/i, "CN"],
  [/\bAustralia\b/i, "AU"],
  [/\bNew Zealand\b/i, "NZ"],
  [/\bCanada\b/i, "CA"],
  [/\b(?:Türkiye|Turkey|Istanbul)\b/i, "TR"],
  [/\bIsrael\b/i, "IL"],
  [/\b(?:United States|Vereinigte Staaten|États-Unis|Estados Unidos|Stati Uniti|Verenigde Staten|U\.S\.A\.|USA)\b/i, "US"],
];

export type Address = {
  country: string;
  /** Estado / região quando conhecido (ex. Wyoming). */
  region: string | null;
};

export type Headquarters = Address & {
  source: "address" | "legal_form";
};

/** Lê uma morada num pedaço de texto. */
export function parseAddress(
  text: string,
): Address | null {
  // «Sheridan, WY 82801»
  for (const m of text.matchAll(/\b([A-Z]{2})[\s,.]+\d{5}(?:-\d{4})?\b/g)) {
    const state = US_STATES[m[1]!];
    if (state) return { country: "US", region: state };
  }
  // «Casper, Wyoming 82609»
  for (const state of Object.values(US_STATES)) {
    if (new RegExp(`\\b${state}[\\s,]+\\d{5}\\b`, "i").test(text)) {
      return { country: "US", region: state };
    }
  }
  // Código postal do Reino Unido
  if (/\b[A-Z]{1,2}\d[A-Z\d]?\s\d[ABD-HJLNP-UW-Z]{2}\b/.test(text)) {
    return { country: "GB", region: null };
  }

  // Um país ou estado solto pode ser só o mercado («vendemos em Espanha»):
  // só é morada se vier depois de um número (rua ou código postal) na mesma zona.
  let best: { index: number; country: string; region: string | null } | null = null;
  const firstDigit = text.search(/\d/);
  for (const [re, country] of COUNTRY_NAMES) {
    const index = text.search(re);
    if (country !== "HK" && (firstDigit < 0 || firstDigit > index)) continue;
    if (index >= 0 && (!best || index < best.index)) {
      best = { index, country, region: null };
    }
  }
  for (const state of Object.values(US_STATES)) {
    if (AMBIGUOUS_STATES.has(state)) continue;
    const index = text.search(new RegExp(`\\b${state}\\b`));
    if (firstDigit < 0 || firstDigit > index) continue;
    if (index >= 0 && (!best || index < best.index || best.country === "US")) {
      best = { index, country: "US", region: state };
    }
  }
  return best ? { country: best.country, region: best.region } : null;
}

/** Morada junto ao nome da empresa (primeiro depois do nome, depois antes). */
export function findAddressNearName(
  text: string,
  name: string,
): Address | null {
  const positions = findNamePositions(text, name);
  for (const p of positions) {
    const after = parseAddress(text.slice(p.end, p.end + 220));
    if (after) return after;
  }
  for (const p of positions) {
    const before = parseAddress(text.slice(Math.max(0, p.start - 140), p.start));
    if (before) return before;
  }
  return null;
}

/** Sede: morada mais repetida; sem morada, deduz pela forma jurídica. */
export function resolveHeadquarters(
  name: string,
  addresses: Address[],
): Headquarters | null {
  if (addresses.length > 0) {
    const votes = new Map<string, { n: number; a: Address }>();
    for (const a of addresses) {
      const k = `${a.country}|${a.region ?? ""}`;
      const v = votes.get(k);
      if (v) v.n += 1;
      else votes.set(k, { n: 1, a });
    }
    const top = [...votes.values()].sort(
      (x, y) => y.n - x.n || Number(Boolean(y.a.region)) - Number(Boolean(x.a.region)),
    )[0]!;
    return { ...top.a, source: "address" };
  }
  const { country } = splitLegalForm(name);
  return country ? { country, region: null, source: "legal_form" } : null;
}
