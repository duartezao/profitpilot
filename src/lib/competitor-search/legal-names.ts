/**
 * Nomes legais de empresas: extrair de texto, normalizar e comparar.
 * Módulo puro (sem rede nem BD).
 */

export type PageKind =
  | "impressum"
  | "legal"
  | "terms"
  | "privacy"
  | "refund"
  | "contact"
  | "about"
  | "home"
  | "other";

export type TextPage = { kind: PageKind; url: string; text: string };

type LegalForm = {
  /** Fonte regex sobre o texto original (sem flag i, salvo indicação). */
  re: string;
  /** Forma normalizada, igual à que `companyKey` produz. */
  key: string;
  country: string | null;
  /** Só aceitar se a página tiver este sinal (formas curtas e ambíguas). */
  requires?: RegExp;
};

const NORDIC_RE =
  /org\.?\s?-?\s?n(?:umme)?r|organisasjonsnummer|sverige|sweden|stockholm|göteborg|norge|norway|oslo/i;

/** Ordem importa: as mais longas primeiro («Pty Ltd» antes de «Ltd»). */
const LEGAL_FORMS: LegalForm[] = [
  { re: "GmbH\\s*&\\s*Co\\.?\\s*KG", key: "GMBH AND CO KG", country: "DE" },
  { re: "UG\\s*\\(\\s*haftungsbeschränkt\\s*\\)", key: "UG HAFTUNGSBESCHRANKT", country: "DE" },
  { re: "Limited Liability Company|LIMITED LIABILITY COMPANY", key: "LLC", country: "US" },
  { re: "L\\.\\s?L\\.\\s?C\\.?|LLC|Llc", key: "LLC", country: "US" },
  { re: "Pty\\.?\\s+(?:Ltd|Limited)\\.?|PTY\\.?\\s+(?:LTD|LIMITED)\\.?", key: "PTY LTD", country: "AU" },
  { re: "Pte\\.?\\s+(?:Ltd|Limited)\\.?|PTE\\.?\\s+(?:LTD|LIMITED)\\.?", key: "PTE LTD", country: "SG" },
  { re: "Co\\.?,?\\s+(?:Ltd|Limited)\\.?|CO\\.?,?\\s+(?:LTD|LIMITED)\\.?", key: "CO LTD", country: null },
  { re: "Unipessoal,?\\s+(?:Lda|LDA)\\.?|UNIPESSOAL,?\\s+LDA\\.?", key: "UNIPESSOAL LDA", country: "PT" },
  { re: "L(?:da|DA)\\.?", key: "LDA", country: "PT" },
  { re: "Sp\\.?\\s?z\\s?o\\.?\\s?o\\.?|SP\\.?\\s?Z\\s?O\\.?\\s?O\\.?", key: "SP Z OO", country: "PL" },
  { re: "S\\.?\\s?à\\s?r\\.?\\s?l\\.?|SARL|S\\.A\\.R\\.L\\.?", key: "SARL", country: "FR" },
  { re: "SASU", key: "SASU", country: "FR" },
  { re: "EURL", key: "EURL", country: "FR" },
  { re: "S\\.A\\.S\\.?|SAS", key: "SAS", country: "FR" },
  { re: "S\\.?r\\.?l\\.?s\\.?|SRLS", key: "SRLS", country: "IT" },
  { re: "S\\.\\s?r\\.\\s?l\\.?|Srl|SRL|S\\.R\\.L\\.?", key: "SRL", country: "IT" },
  { re: "S\\.p\\.A\\.?|SpA|S\\.P\\.A\\.?", key: "SPA", country: "IT" },
  { re: "S\\.L\\.U\\.?|SLU", key: "SLU", country: "ES" },
  { re: "S\\.L\\.?|SL", key: "SL", country: "ES" },
  { re: "GmbH|GMBH|Gmbh", key: "GMBH", country: "DE" },
  { re: "OHG", key: "OHG", country: "DE" },
  { re: "e\\.\\s?K\\.|e\\.\\s?Kfm\\.", key: "EK", country: "DE" },
  { re: "KG", key: "KG", country: "DE" },
  { re: "UG", key: "UG", country: "DE" },
  { re: "AG", key: "AG", country: "DE" },
  { re: "B\\.\\s?V\\.?|BV", key: "BV", country: "NL" },
  { re: "V\\.O\\.F\\.?|VOF", key: "VOF", country: "NL" },
  { re: "N\\.V\\.?|NV", key: "NV", country: "NL" },
  { re: "s\\.\\s?r\\.\\s?o\\.", key: "SRO", country: "CZ" },
  { re: "d\\.\\s?o\\.\\s?o\\.", key: "DOO", country: null },
  { re: "Kft\\.?|KFT", key: "KFT", country: "HU" },
  { re: "UAB", key: "UAB", country: "LT" },
  { re: "SIA", key: "SIA", country: "LV" },
  { re: "OÜ", key: "OU", country: "EE" },
  { re: "ApS|APS", key: "APS", country: "DK" },
  { re: "A\\/S", key: "A S", country: "DK" },
  { re: "Oy|OY", key: "OY", country: "FI" },
  { re: "AB", key: "AB", country: "SE", requires: NORDIC_RE },
  { re: "AS", key: "AS", country: "NO", requires: NORDIC_RE },
  { re: "FZ-LLC|FZCO|FZE|FZC", key: "FZCO", country: "AE" },
  { re: "Incorporated|INCORPORATED|Inc\\.?|INC\\.?", key: "INC", country: "US" },
  { re: "Corporation|CORPORATION|Corp\\.?|CORP\\.?", key: "CORP", country: "US" },
  { re: "LLP|L\\.L\\.P\\.?", key: "LLP", country: "GB" },
  { re: "PLC|plc", key: "PLC", country: "GB" },
  { re: "Ltd\\.?|LTD\\.?|Limited|LIMITED", key: "LTD", country: "GB" },
  { re: "S\\.A\\.?|SA", key: "SA", country: null },
];

const FORM_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${LEGAL_FORMS.map((f) => `(${f.re})`).join("|")})(?![\\p{L}\\p{N}])`,
  "gu",
);

/** Empresas que aparecem em quase todas as lojas (plataforma, pagamentos, ads…). */
const IGNORED_COMPANY_RE =
  /\b(SHOPIFY|PAYPAL|KLARNA|GOOGLE|YOUTUBE|META PLATFORMS|FACEBOOK|INSTAGRAM|WHATSAPP|STRIPE|APPLE|AMAZON|MICROSOFT|TIKTOK|BYTEDANCE|PINTEREST|KLAVIYO|CLOUDFLARE|TWITTER|X CORP|SNAP INC|SNAPCHAT|LINKEDIN|HOTJAR|CRITEO|TABOOLA|OUTBRAIN|DHL|UPS|UNITED PARCEL|FEDEX|DPD|HERMES|GLS|POSTNL|DEUTSCHE POST|ADYEN|MOLLIE|VISA|MASTERCARD|AMERICAN EXPRESS|TRUSTPILOT|TRUSTED SHOPS|LOOX|JUDGE ME|YOTPO|OMNISEND|MAILCHIMP|INTUIT|ROCKET SCIENCE GROUP|ZENDESK|GORGIAS|AFTERPAY|CLEARPAY|RIVERTY|SCALAPAY|SEZZLE|AFFIRM|SOFORT|GIROPAY|BRAINTREE|AWIN|VIMEO|AUTOMATTIC|WOOCOMMERCE|WIX COM|SQUARESPACE|SENDCLOUD|SENTRY|ORACLE|SALESFORCE|HUBSPOT|TWILIO|SENDGRID|FASTLY|AKAMAI|SPOTIFY|REDDIT|QUANTCAST|ONETRUST|USERCENTRICS|COOKIEBOT|CYBOT|PANDECTES|WORLDPAY|CHECKOUT COM|TRIPLE WHALE|PARCELPANEL|17TRACK|AFTERSHIP|SPHERITY|INTUITION MACHINES|SMSBUMP|CO OP SOCIETY)\b/;

/**
 * «SA», «NV» e «SIA» também são palavras e estados: «Las Vegas, NV 89109»,
 * «Adelaide SA 5000», «Adelaide (SA)», «UNE DÉCENNIE QUI LAISSE SA MARQUE».
 */
function isPlainWord(form: string, before: string, after: string): boolean {
  if (!/^(?:SA|NV|SIA)$/.test(form)) return false;
  if (before === "(") return true;
  if (/^[ \t]+\p{Lu}{2,}/u.test(after)) return true;
  if (form === "NV") return /^[\s,]*\d{5}(?!\d)/.test(after);
  return form === "SA" && /^[ \t]+\d{4}(?!\d)/.test(after);
}

export function isIgnoredCompany(name: string): boolean {
  return IGNORED_COMPANY_RE.test(companyKey(name));
}

/** Palavras de ligação que nunca fazem parte do nome — o nome começa depois delas. */
const HARD_STOP = new Set(
  (
    "the a an by is are was be been or with from for to in on at as if our we this that these your you us not may can shall must has have between under via called copyright © " +
    "von der die das des dem den ein eine ist sind durch für mit bei im am zum zur und/oder gemäß door het een par est une por es una pela pelo " +
    "names operated owned managed run provided powered betrieben exploité édité operado gestito operat"
  ).split(/\s+/),
);

/** Rótulos colados antes do nome («Impressum Acme GmbH»); no meio são legítimos («Lumen Trading BV»). */
const LEADING_LABEL = new Set(
  (
    "limited liability name registered trading trade business operator owner seller vendor merchant company website site store shop home address contact information legal notice policy policies privacy terms conditions service about welcome please entity controller responsible publisher post extra gratis rabatt versand free shipping all rights reserved products view more now edition time " +
    "firma firmenname unternehmen unternehmensname betreiber inhaber anbieter diensteanbieter impressum angaben kontakt anschrift adresse verantwortlich verantwortlicher vertreten handelsname handelsmarke website-betreiber " +
    "bedrijf bedrijfsnaam handelsnaam onderdeel eigenaar uitgever colofon société éditeur raison mentions légales dénomination empresa nombre razón denominación titular aviso responsable " +
    "titolare ragione denominazione sociale note legali nome denominação responsável propriedade"
  ).split(/\s+/),
);

const CONNECTORS = new Set([
  "&", "+", "and", "und", "et", "y", "e", "en", "de", "la", "le", "du", "di", "da", "do", "van", "of",
]);

/** «House of X» mantém o «of»; «trade name of X» não. */
const OF_KEEPERS = new Set([
  "house", "world", "art", "home", "kingdom", "land", "city", "best", "isle", "school", "maison",
]);

const GENERIC_CORE = new Set([
  "GROUP", "INTERNATIONAL", "ENTERPRISES", "ENTERPRISE", "HOLDING", "HOLDINGS", "OUTLET", "COMPANY", "ECOM",
  "ECOMMERCE", "COMMERCE", "TRADING", "SERVICES", "SOLUTIONS", "GLOBAL", "BRANDS", "RETAIL", "ONLINE", "SHOP",
  "WOMEN", "MEN", "KIDS", "YEAR", "LIFETIME", "STORE", "THE", "AND", "CO", "MEDIA", "VENTURES", "PARTNERS", "INVESTMENTS", "UK", "USA", "EUROPE", "EU",
]);

function stripDiacritics(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}+/gu, "");
}

/** Normaliza texto para comparação: maiúsculas, sem acentos nem pontuação. */
export function normalizeForMatch(input: string): string {
  let s = stripDiacritics(input.replace(/ß/g, "ss")).toUpperCase();
  s = s.replace(/&/g, " AND ");
  // «L.L.C.» → «LLC», «B. V.» → «BV»
  s = s.replace(/(?<![\p{L}\p{N}])(\p{L})\.\s?(?=\p{L}(?:\.|(?![\p{L}\p{N}])))/gu, "$1");
  s = s.replace(/['’`´]/g, "");
  s = s.replace(/[^\p{L}\p{N}]+/gu, " ");
  s = ` ${s.trim()} `;
  s = s
    .replace(/ LIMITED LIABILITY COMPANY /g, " LLC ")
    .replace(/ LIMITED /g, " LTD ")
    .replace(/ INCORPORATED /g, " INC ")
    .replace(/ CORPORATION /g, " CORP ")
    .replace(/ SA RL /g, " SARL ")
    .replace(/ SP Z O O /g, " SP Z OO ");
  return s.trim();
}

/** Chave única de uma empresa («Nordlicht Commerce, L.L.C.» = «NORDLICHT COMMERCE LLC»). */
export function companyKey(name: string): string {
  return normalizeForMatch(name);
}

const FORM_KEYS = LEGAL_FORMS.map((f) => ({ key: f.key, country: f.country })).sort(
  (a, b) => b.key.length - a.key.length,
);

/** Separa o nome da forma jurídica: { core: "NORDLICHT COMMERCE", form: "LLC", country: "US" }. */
export function splitLegalForm(name: string): {
  core: string;
  form: string | null;
  country: string | null;
} {
  const key = companyKey(name);
  for (const f of FORM_KEYS) {
    if (key.endsWith(` ${f.key}`)) {
      return {
        core: key.slice(0, -f.key.length).trim(),
        form: f.key,
        country: f.country,
      };
    }
  }
  return { core: key, form: null, country: null };
}

/** Só palavras genéricas («INTERNATIONAL LTD») — pesquisar isto não identifica ninguém. */
export function isGenericCompanyName(name: string): boolean {
  const { core } = splitLegalForm(name);
  const words = core.split(" ").filter(Boolean);
  if (words.length === 0) return true;
  return words.every((w) => GENERIC_CORE.has(w) || /^\d+$/.test(w) || w.length < 2);
}

export type NameMatch = "full" | "partial" | "none";

/** `normalizedText` tem de vir de `normalizeForMatch`. */
export function matchName(normalizedText: string, name: string): NameMatch {
  const hay = ` ${normalizedText} `;
  const key = companyKey(name);
  if (!key) return "none";
  if (hay.includes(` ${key} `)) return "full";
  const { core, form } = splitLegalForm(name);
  if (!form) return "none";
  const words = core.split(" ").filter(Boolean);
  const distinctive =
    !isGenericCompanyName(name) && (words.length >= 2 || core.length >= 7);
  if (distinctive && hay.includes(` ${core} `)) return "partial";
  return "none";
}

/** Posições (no texto original) onde o nome aparece, com ou sem forma jurídica. */
export function findNamePositions(
  text: string,
  name: string,
  limit = 12,
): Array<{ start: number; end: number }> {
  const { core } = splitLegalForm(name);
  const words = core.split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const hay = foldKeepingLength(text);
  const re = new RegExp(
    `(?<![\\p{L}\\p{N}])${words
      .map((w) => (w === "AND" ? "(?:AND|&)" : escapeRe(w)))
      .join("[^\\p{L}\\p{N}]{1,4}")}(?![\\p{L}\\p{N}])`,
    "gu",
  );
  const out: Array<{ start: number; end: number }> = [];
  for (const m of hay.matchAll(re)) {
    out.push({ start: m.index, end: m.index + m[0].length });
    if (out.length >= limit) break;
  }
  return out;
}

/** Maiúsculas sem acentos mantendo o comprimento (para os índices baterem certo). */
function foldKeepingLength(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const f = stripDiacritics(c).toUpperCase();
    out += f.length === 1 ? f : c;
  }
  return out;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Extrai o nome imediatamente antes de uma forma jurídica. */
function nameBefore(prefix: string): string | null {
  const line = prefix.slice(prefix.lastIndexOf("\n") + 1).trimEnd();
  const tokens = line
    .replace(/[,(]\s*$/, "")
    .split(/\s+/)
    .filter(Boolean);
  const picked: string[] = [];

  for (let i = tokens.length - 1; i >= 0 && picked.length < 6; i--) {
    const raw = tokens[i]!;
    const isLast = picked.length === 0;
    const isInitial = /^(?:\p{Lu}\.)+$/u.test(raw) || /^(?:St|Dr|Mr|Bros|Co)\.$/.test(raw);
    // Pontuação no fim de um token = fim de frase / rótulo («Betreiber:»)
    if (!isLast && !isInitial && /[.:;,!?)»”"|•·–—>]$/.test(raw)) break;
    if (isLast && /[:;!?|•·>]$/.test(raw)) break;

    const token = raw.replace(/^[("„“«'*]+|[)"“”»'*,]+$/g, "");
    if (!token) break;
    const lower = token.toLowerCase();

    if (lower === "of") {
      const prev = tokens[i - 1]?.toLowerCase() ?? "";
      if (!OF_KEEPERS.has(prev)) break;
      picked.unshift(token);
      continue;
    }
    if (CONNECTORS.has(lower)) {
      picked.unshift(token);
      continue;
    }
    if (HARD_STOP.has(lower)) break;
    if (/^(?:19|20)\d{2}$/.test(token)) break;
    if (!/^[\p{Lu}\p{N}]/u.test(token)) {
      // Marcas em minúsculas («iBrand») só se tiverem maiúscula no meio
      if (!/^\p{Ll}\p{Lu}/u.test(token)) break;
    }
    if (/[@/\\{}<>=]/.test(token)) break;
    picked.unshift(token);
    // Aspas de abertura marcam o início do nome
    if (/^[("„“«]/.test(raw)) break;
  }

  while (
    picked.length &&
    (CONNECTORS.has(picked[0]!.toLowerCase()) || LEADING_LABEL.has(picked[0]!.toLowerCase()))
  ) {
    picked.shift();
  }
  while (picked.length && CONNECTORS.has(picked[picked.length - 1]!.toLowerCase())) {
    picked.pop();
  }
  const name = picked.join(" ").trim();
  if (name.length < 2 || !/\p{L}/u.test(name)) return null;
  return name;
}

export type ExtractedName = {
  name: string;
  key: string;
  count: number;
  /** Texto do tipo «operado por» / «Diensteanbieter» logo antes. */
  operator: boolean;
};

const OPERATOR_RE =
  /(operated by|owned by|managed by|run by|company name|legal name|trade ?name of|trading name of|betrieben von|betreiber|handelsname|handelsmarke|diensteanbieter|angaben gem|§\s?5|firmenname|éditeur|édité par|exploité par|raison sociale|dénomination|gestito da|titolare|ragione sociale|razón social|titular|operado por|responsable|bedrijfsnaam|handelsnaam|onderdeel van|denominação|propriedade de)/i;

/** Todos os nomes legais plausíveis de um texto (sem as empresas ignoradas). */
export function extractLegalNames(text: string): ExtractedName[] {
  const found = new Map<string, ExtractedName>();
  for (const m of text.matchAll(FORM_RE)) {
    const groupIdx = m.slice(1).findIndex((g) => g !== undefined);
    const form = LEGAL_FORMS[groupIdx];
    if (!form) continue;
    if (form.requires) {
      // «OBJECTION AS SOON AS…»: só conta no fim da linha ou antes de pontuação/morada
      const next = text.slice(m.index + m[0].length, m.index + m[0].length + 5);
      if (!form.requires.test(text) || !/^\s*(?:$|[\n,.;:()|\d–-]|org)/i.test(next)) continue;
    }
    if (isPlainWord(m[0], text.charAt(m.index - 1), text.slice(m.index + m[0].length, m.index + m[0].length + 20))) continue;
    // «Limited Edition», «Limited to…», «Limited Structural Warranty»
    if (form.key === "LTD") {
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
      if (/^\s+(?:\p{L}+\s+){1,2}warrant/iu.test(after)) continue;
      if (/^\s+(edition|time|warrant|liab|offer|stock|quantit|to |by |editie|auflage)/i.test(after)) continue;
    }
    const core = nameBefore(text.slice(Math.max(0, m.index - 140), m.index));
    if (!core) continue;
    const name = `${core} ${m[0].replace(/\s+/g, " ").trim()}`;
    if (name.length > 80 || isGenericCompanyName(name) || isIgnoredCompany(name)) continue;
    const key = companyKey(name);
    const before = text.slice(Math.max(0, m.index - core.length - 90), m.index - core.length);
    const operator = OPERATOR_RE.test(before);
    const prev = found.get(key);
    if (prev) {
      prev.count += 1;
      prev.operator ||= operator;
    } else {
      found.set(key, { name, key, count: 1, operator });
    }
  }
  return [...found.values()];
}

/** O que está no aviso legal ou no Impressum conta mais. */
const PAGE_WEIGHT: Record<PageKind, number> = {
  impressum: 10,
  legal: 10,
  terms: 6,
  privacy: 5,
  refund: 4,
  contact: 4,
  about: 2,
  home: 2,
  other: 1,
};

export type OwnerCandidate = { name: string; key: string; score: number };

/** Escolhe a empresa dona de uma loja a partir das páginas lidas. */
export function rankOwners(pages: TextPage[]): OwnerCandidate[] {
  const byKey = new Map<string, OwnerCandidate>();
  for (const page of pages) {
    for (const n of extractLegalNames(page.text)) {
      const score =
        PAGE_WEIGHT[page.kind] * (1 + Math.min(n.count - 1, 2) * 0.25) +
        (n.operator ? 6 : 0);
      const prev = byKey.get(n.key);
      if (prev) prev.score += score;
      else byKey.set(n.key, { name: n.name, key: n.key, score });
    }
  }
  return [...byKey.values()].sort((a, b) => b.score - a.score);
}
