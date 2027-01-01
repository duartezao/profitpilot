import "server-only";
import {
  extractLegalNames,
  matchName,
  normalizeForMatch,
  rankOwners,
  type NameMatch,
  type PageKind,
  type TextPage,
} from "@/lib/competitor-search/legal-names";
import {
  findLegalLinks,
  htmlToText,
  isClosedStore,
  isPasswordPage,
  isShopifyHtml,
  looksLikeForum,
  pageKindFromUrl,
  readStoreMeta,
  sellsSomething,
} from "@/lib/competitor-search/page-signals";
import { findAddressNearName, resolveMarket, type Address, type MarketSource } from "@/lib/competitor-search/places";
import {
  classifySite,
  findLeads,
  normalizeHostname,
  strongest,
  type Candidate,
  type MatchStatus,
  type StoreState,
} from "@/lib/competitor-search/rules";
import { safeGet } from "@/lib/competitor-search/safe-fetch";

const MAX_PAGES = 8;
const SITE_BUDGET_MS = 60_000;
/** Ordem de leitura: primeiro onde o nome da empresa costuma estar. */
const READ_ORDER: PageKind[] = ["legal", "impressum", "terms", "contact", "privacy", "refund", "about"];

const SHOPIFY_PAGES: Array<[PageKind, string]> = [
  ["legal", "/policies/legal-notice"],
  ["impressum", "/pages/impressum"],
  ["terms", "/policies/terms-of-service"],
  ["privacy", "/policies/privacy-policy"],
  ["refund", "/policies/refund-policy"],
  ["contact", "/policies/contact-information"],
  ["contact", "/pages/contact"],
  ["about", "/pages/about-us"],
];
const GENERIC_PAGES: Array<[PageKind, string]> = [
  ["impressum", "/impressum"],
  ["legal", "/legal-notice"],
  ["terms", "/terms"],
  ["privacy", "/privacy-policy"],
  ["contact", "/contact"],
];

export type SiteCrawl = {
  requestedHost: string;
  /** Host final, depois de redirects. */
  host: string;
  state: StoreState;
  isShopify: boolean;
  sells: boolean;
  isForum: boolean;
  brandName: string | null;
  lang: string | null;
  currency: string | null;
  shopCountry: string | null;
  pages: TextPage[];
  /** Ficaram páginas por ler (limite de pedidos ou tempo): a falta do nome não prova nada. */
  incomplete: boolean;
};

/** Abre a página inicial e as páginas legais de um site, até `enough` dizer que chega. */
export async function crawlSite(
  hostInput: string,
  extraUrls: string[] = [],
  enough: (pages: TextPage[]) => boolean = () => false,
): Promise<SiteCrawl> {
  const requestedHost = normalizeHostname(hostInput);
  const deadline = Date.now() + SITE_BUDGET_MS;
  const left = (max: number) => Math.max(500, Math.min(max, deadline - Date.now()));
  const empty: SiteCrawl = {
    requestedHost,
    host: requestedHost,
    state: "unreachable",
    isShopify: false,
    sells: false,
    isForum: false,
    brandName: null,
    lang: null,
    currency: null,
    shopCountry: null,
    pages: [],
    incomplete: false,
  };

  let home =
    (await safeGet(`https://${requestedHost}/`, { timeoutMs: left(9000) })) ??
    (await safeGet(`https://www.${requestedHost}/`, { timeoutMs: left(6000) }));
  if (!home) home = await safeGet(`http://${requestedHost}/`, { timeoutMs: left(6000) });
  if (!home) return empty;
  if (home.limited) return { ...empty, incomplete: true };

  const host = normalizeHostname(home.url);
  const isShopify = isShopifyHtml(home.body);
  const meta = readStoreMeta(home.body);
  const base: SiteCrawl = { ...empty, ...meta, host, isShopify };

  if (isClosedStore(home.status, home.body)) return { ...base, state: "closed" };
  if (isPasswordPage(home.url, home.body)) {
    return { ...base, state: "locked", isShopify: true, sells: true };
  }
  const homeOk = home.status >= 200 && home.status < 300;

  // Páginas a ler: as do Google primeiro, depois as ligadas no site, depois as habituais
  const targets = new Map<string, { kind: PageKind; url: string }>();
  const add = (kind: PageKind, url: string) => {
    try {
      const u = new URL(url);
      u.hash = "";
      if (normalizeHostname(u.hostname) !== host && normalizeHostname(u.hostname) !== requestedHost) return;
      const key = u.pathname.replace(/\/$/, "") + u.search;
      if (key && !targets.has(key)) targets.set(key, { kind, url: u.toString() });
    } catch {
      /* URL inválido */
    }
  };
  for (const url of extraUrls.slice(0, 2)) {
    const kind = pageKindFromUrl(url) ?? "other";
    if (kind !== "home") add(kind, url);
  }
  const linked = homeOk ? findLegalLinks(home.body, home.url) : [];
  for (const l of linked) add(l.kind, l.url);
  const origin = new URL(home.url).origin;
  const kinds = new Set([...targets.values()].map((t) => t.kind));
  for (const [kind, path] of isShopify ? SHOPIFY_PAGES : GENERIC_PAGES) {
    // O tema pode não ligar os termos nem o aviso legal; o resto só se faltar
    if (!kinds.has(kind) || path === "/policies/terms-of-service" || path === "/policies/legal-notice") {
      add(kind, origin + path);
    }
  }

  const fromGoogle = new Set(extraUrls);
  const rank = (t: { kind: PageKind; url: string }) =>
    fromGoogle.has(t.url) ? -1 : READ_ORDER.includes(t.kind) ? READ_ORDER.indexOf(t.kind) : READ_ORDER.length;
  const queue = [...targets.values()].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_PAGES);
  const pages: TextPage[] = [];
  let sells = homeOk && sellsSomething(home.body);
  let isForum = looksLikeForum(home.url, home.body);
  if (homeOk) pages.push({ kind: "home", url: home.url, text: htmlToText(home.body, host) });

  let shopCountry: string | null = null;
  let currency = meta.currency;
  const readMeta = async () => {
    // Só interessa quando o endereço, a língua e a moeda não dizem o mercado. Em dólares também:
    // lida a partir dos EUA, uma loja inglesa pode mostrar USD em vez da sua moeda
    const market = resolveMarket({ host, lang: meta.lang, currency });
    if (!isShopify || (market && !(market.source === "currency" && currency === "USD"))) return;
    const res = await safeGet(`${origin}/meta.json`, { timeoutMs: left(5000) });
    if (res?.status !== 200) return;
    try {
      const j = JSON.parse(res.body) as { country?: string; currency?: string };
      shopCountry = typeof j.country === "string" ? j.country : null;
      if (typeof j.currency === "string") currency = j.currency;
    } catch {
      /* não é JSON */
    }
  };
  let limited = false;
  let done = false;
  const worker = async () => {
    while (!limited && !done && queue.length > 0 && Date.now() < deadline - 500) {
      const t = queue.shift()!;
      const res = await safeGet(t.url, { timeoutMs: left(8000) });
      if (res?.limited) {
        // Insistir só piora: o resto fica para outra altura
        limited = true;
        return;
      }
      if (!res || res.status !== 200 || !res.body) continue;
      // Página inexistente que redireciona para o início ou para outro site
      if (new URL(res.url).pathname === "/" || normalizeHostname(res.url) !== host) continue;
      pages.push({ kind: t.kind, url: res.url, text: htmlToText(res.body, host) });
      if (!sells && sellsSomething(res.body)) sells = true;
      if (looksLikeForum(res.url, res.body)) isForum = true;
      if (enough(pages)) done = true;
    }
  };
  await Promise.all([worker(), worker()]);
  if (!limited) await readMeta();

  return {
    ...base,
    state: pages.length > 0 ? "open" : "unreachable",
    sells,
    isForum,
    currency,
    shopCountry,
    pages,
    incomplete: limited || (!done && queue.length > 0),
  };
}

export type SiteVerdict = {
  requestedHost: string;
  host: string;
  status: MatchStatus;
  reason: string;
  state: StoreState;
  isShopify: boolean;
  brandName: string | null;
  lang: string | null;
  currency: string | null;
  country: string | null;
  countrySource: MarketSource | null;
  /** Página onde o nome foi encontrado. */
  foundOn: string | null;
  /** Moradas lidas junto ao nome (uma por página). */
  addresses: Address[];
  leads: string[];
};

const STRONG: PageKind[] = ["legal", "impressum", "terms"];
/** Com o nome mas sem morada ainda vale a pena ler mais umas páginas (dá a sede). */
const PAGES_FOR_ADDRESS = 5;

/** Chega para saber o dono: um nome claro numa página forte. */
export function ownerIsClear(pages: TextPage[]): boolean {
  const [best, second] = rankOwners(pages.filter((p) => STRONG.includes(p.kind)));
  if (!best || (second && best.score < second.score * 1.5)) return false;
  return pages.length >= PAGES_FOR_ADDRESS || pages.some((p) => findAddressNearName(p.text, best.name));
}

/** Chega para confirmar uma empresa: nome completo numa página legal. */
export function nameIsClear(name: string): (pages: TextPage[]) => boolean {
  return (pages) => {
    const found = pages.filter(
      (p) => p.kind !== "home" && p.kind !== "other" && matchName(normalizeForMatch(p.text), name) === "full",
    );
    if (found.length === 0) return false;
    return pages.length >= PAGES_FOR_ADDRESS || found.some((p) => findAddressNearName(p.text, name));
  };
}

/** Confirma (ou não) que um site pertence à empresa. */
export function judgeSite(crawl: SiteCrawl, name: string, candidate: Candidate): SiteVerdict {
  let onSite: NameMatch = "none";
  let onOtherPages: NameMatch = "none";
  let foundOn: string | null = null;
  let companiesOnPage = 0;
  const addresses: Address[] = [];
  const leads = new Set<string>();

  // Início por último: a prova deve ser a página legal, não o rodapé
  const pages = [...crawl.pages].sort((a, b) => Number(a.kind === "home") - Number(b.kind === "home"));
  for (const page of pages) {
    const m = matchName(normalizeForMatch(page.text), name);
    if (m === "none") continue;
    if (page.kind === "other") {
      onOtherPages = strongest(onOtherPages, m);
    } else {
      if (strongest(onSite, m) !== onSite) foundOn = page.url;
      onSite = strongest(onSite, m);
    }
    foundOn ??= page.url;
    companiesOnPage = Math.max(companiesOnPage, extractLegalNames(page.text).length);
    for (const h of findLeads(page.text, name, crawl.host)) leads.add(h);
    const address = m === "full" ? findAddressNearName(page.text, name) : null;
    if (address) addresses.push(address);
  }

  const nameSeen = onSite !== "none" || onOtherPages !== "none";
  const isDirectory =
    nameSeen &&
    (crawl.isForum || (!crawl.sells && companiesOnPage >= 4) || (onSite === "none" && companiesOnPage >= 4));

  const { status, reason } = classifySite({
    state: crawl.state,
    isShopify: crawl.isShopify,
    sells: crawl.sells,
    onSite,
    onOtherPages,
    isDirectory,
    source: candidate.source,
    evidence: candidate.evidence,
    incomplete: crawl.incomplete,
  });
  const market = resolveMarket({
    host: crawl.host,
    lang: crawl.lang,
    currency: crawl.currency,
    shopCountry: crawl.shopCountry,
  });

  return {
    requestedHost: crawl.requestedHost,
    host: crawl.host,
    status,
    reason,
    state: crawl.state,
    isShopify: crawl.isShopify,
    brandName: crawl.brandName,
    lang: crawl.lang,
    currency: crawl.currency,
    country: market?.country ?? null,
    countrySource: market?.source ?? null,
    foundOn: foundOn ?? candidate.urls[0] ?? null,
    addresses,
    leads: [...leads],
  };
}
