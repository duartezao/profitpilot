/**
 * Regras da pesquisa: queries, filtro de hosts, pistas e classificação.
 * Módulo puro (sem rede nem BD).
 */
import {
  findNamePositions,
  matchName,
  normalizeForMatch,
  type NameMatch,
} from "@/lib/competitor-search/legal-names";

export const MAX_GOOGLE_SITES = 24;
export const MAX_SITES = 45;
export const SITES_IN_PARALLEL = 3;
export const CREDITS_PER_COMPANY = 4;
export const SYNC_EVERY_DAYS = 7;

export function normalizeHostname(input: string): string {
  let s = input.trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, "").replace(/^[^/@\s]*@/, "");
  s = s.split(/[/?#\s]/)[0] ?? "";
  s = s.replace(/:\d+$/, "").replace(/\.+$/, "").replace(/^www\d?\./, "");
  return s;
}

/** Nome ou link? «loja.com» e «https://…» são links; o resto é nome. */
export function parseSearchInput(
  raw: string,
): { kind: "link"; host: string; label: string } | { kind: "name"; label: string } | null {
  const text = raw.trim().replace(/\s+/g, " ").replace(/^["'“”]+|["'“”]+$/g, "");
  if (text.length < 3) return null;
  const host = normalizeHostname(text);
  if (
    (/^https?:\/\//i.test(text) || !text.includes(" ")) &&
    /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/.test(host)
  ) {
    return { kind: "link", host, label: host };
  }
  if (/^https?:\/\//i.test(text) || !/\p{L}{2}/u.test(text)) return null;
  return { kind: "name", label: text.slice(0, 120) };
}

export function buildQueries(name: string): string[] {
  const q = `"${name.replace(/["“”]/g, "").trim()}"`;
  return [
    q,
    `${q} (terms OR privacy OR refund)`,
    `${q} (impressum OR "legal notice" OR "mentions légales" OR "aviso legal" OR "note legali" OR colofon)`,
    `${q} (shop OR store OR winkel OR boutique OR tienda OR loja OR negozio)`,
  ];
}

/** Nome do domínio sem TLD → excluído em qualquer país (amazon.de, ebay.fr…). */
const EXCLUDED_LABELS = new Set(
  (
    // redes sociais
    "facebook instagram twitter tiktok linkedin pinterest youtube reddit snapchat threads tumblr quora medium whatsapp telegram discord vk weibo xing " +
    // marketplaces
    "amazon ebay etsy aliexpress alibaba temu shein wish walmart zalando bol otto kaufland cdiscount fnac allegro emag rakuten mercadolibre mercadolivre olx vinted depop marktplaats leboncoin wallapop craigslist gumtree faire ankorstore poshmark onbuy fruugo joom dhgate made-in-china idealo pricerunner kelkoo stockx " +
    // registos e bases de dados de empresas
    "opencorporates northdata bizapedia dnb bloomberg zoominfo crunchbase pappers societe infogreffe verif einforma infocif axesor empresia kvk companyinfo openkvk handelsregister unternehmensregister firmenwissen companyhouse creditsafe endole companieslist bizprofile corporationwiki opengovus opencorp owler rocketreach apollo signalhire dato-capital datocapital companycheck checkcompany moneyhouse europages kompass cylex racius informadb eprocurement lei-lookup lei bizstanding govbox companiesintheuk globaldatabase tracxn pitchbook glassdoor indeed " +
    // apps e plataformas
    "apkpure apkcombo appbrain play apps shopify myshopify-apps wordpress github gitlab google bing yahoo duckduckgo apple microsoft cloudflare amazonaws wikipedia archive scribd slideshare issuu " +
    // infra que aparece como link em todas as lojas
    "paypal klarna stripe klaviyo trustpilot whois w3 example gstatic googleapis googletagmanager doubleclick cdninstagram fbcdn vimeo jsdelivr hcaptcha recaptcha youronlinechoices optout aboutads networkadvertising allaboutcookies aboutcookies"
  ).split(/\s+/),
);

const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "ac", "edu", "gob", "gouv", "or", "ne"]);

export function isExcludedHost(hostInput: string): boolean {
  const host = normalizeHostname(hostInput);
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,24}$/.test(host)) return true;
  // Loja ainda sem domínio próprio: conta. O resto de shopify.com não.
  if (/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(host)) return false;
  if (/(^|\.)(x\.com|t\.co|t\.me|fb\.com|wa\.me|youtu\.be|bit\.ly|goo\.gl|linktr\.ee)$/.test(host)) return true;
  if (/(^|\.)(gov|gob|gouv|govt|mil|gub|gc|bund|europa)(\.[a-z]{2,3})?$/.test(host)) return true;
  if (/(^|\.)(admin\.ch|overheid\.nl|belgium\.be|boe\.es|borme\.es|service-public\.fr)$/.test(host)) return true;
  const labels = host.split(".");
  if (/^(cdn|static|assets|img|images|media|fonts|api|tracking|pixel|analytics|apps|play|docs|help|support)$/.test(labels[0]!) && labels.length > 2) {
    return true;
  }
  let i = labels.length - 2;
  if (i > 0 && SECOND_LEVEL.has(labels[i]!)) i -= 1;
  return EXCLUDED_LABELS.has(labels[i]!);
}

export type SearchHit = { link: string; title?: string; snippet?: string; position?: number };

export type SiteSource = "google" | "list" | "known" | "manual" | "link" | "ads";

export type Candidate = {
  host: string;
  source: SiteSource;
  /** Páginas concretas onde o Google / a lista viu o nome. */
  urls: string[];
  /** Nome visto fora do site (Google ou lista). */
  evidence: NameMatch;
};

const LEGAL_URL_RE =
  /impressum|imprint|legal|terms|privacy|policies|refund|agb|datenschutz|voorwaarden|colofon|condic|cgv/i;

/** Junta os resultados das 4 pesquisas num ranking de sites, já filtrado. */
export function mergeHits(name: string, results: SearchHit[][]): Candidate[] {
  const byHost = new Map<string, Candidate & { score: number }>();
  for (const hits of results) {
    hits.forEach((hit, i) => {
      const host = normalizeHostname(hit.link ?? "");
      if (!host || isExcludedHost(host)) return;
      const seen = matchName(
        normalizeForMatch(`${hit.title ?? ""} . ${hit.snippet ?? ""}`),
        name,
      );
      const score =
        1 / ((hit.position ?? i + 1) + 1) +
        (seen === "full" ? 1 : seen === "partial" ? 0.4 : 0) +
        (LEGAL_URL_RE.test(hit.link) ? 0.5 : 0);
      const prev = byHost.get(host);
      if (prev) {
        prev.score += score;
        prev.evidence = strongest(prev.evidence, seen);
        if (prev.urls.length < 2 && !prev.urls.includes(hit.link)) prev.urls.push(hit.link);
      } else {
        byHost.set(host, { host, source: "google", urls: [hit.link], evidence: seen, score });
      }
    });
  }
  return [...byHost.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_GOOGLE_SITES)
    .map(({ host, source, urls, evidence }) => ({ host, source, urls, evidence }));
}

export function strongest(a: NameMatch, b: NameMatch): NameMatch {
  const rank = { none: 0, partial: 1, full: 2 } as const;
  return rank[b] > rank[a] ? b : a;
}

const DOMAIN_RE =
  /(?<![@\p{L}\p{N}.-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|shop|store|online|boutique|fashion|eu|co|io|de|at|ch|nl|be|lu|fr|it|es|pt|uk|ie|pl|cz|sk|hu|ro|bg|gr|hr|si|se|dk|no|fi|ee|lv|lt|us|ca|au|nz|jp|sg|ae|tr|za|br|mx))(?![\p{L}\p{N}-]|\.\p{L})/giu;

/** Domínios escritos ao lado do nome da empresa. */
export function findLeads(text: string, name: string, selfHost: string): string[] {
  const out = new Set<string>();
  for (const p of findNamePositions(text, name, 40)) {
    const around = text.slice(Math.max(0, p.start - 160), p.end + 160);
    for (const m of around.matchAll(DOMAIN_RE)) {
      const host = normalizeHostname(m[1]!);
      if (host !== selfHost && !isExcludedHost(host)) out.add(host);
    }
  }
  return [...out];
}

export type StoreState = "open" | "locked" | "closed" | "unreachable";
export type MatchStatus = "confirmed" | "probable" | "discarded";

export type SiteFacts = {
  state: StoreState;
  isShopify: boolean;
  sells: boolean;
  /** Nome nas páginas próprias do site (legais, contacto, início…). */
  onSite: NameMatch;
  /** Nome só em artigos / páginas soltas do site. */
  onOtherPages: NameMatch;
  /** Fórum, revista ou diretório com várias empresas. */
  isDirectory: boolean;
  source: SiteSource;
  evidence: NameMatch;
  /** Não foi possível ler todas as páginas (limite de pedidos ou tempo). */
  incomplete?: boolean;
};

/** Manter a empresa que a loja já tem, em vez de gravar o resultado desta verificação. */
export function keepsCompany(s: {
  status: MatchStatus | "no_owner";
  /** A loja já tem empresa. */
  hasCompany: boolean;
  /** …e é a que está a ser verificada. */
  mine: boolean;
  wasConfirmed: boolean;
  /** Confirmada por quem usa a app. */
  byHand: boolean;
}): boolean {
  if (!s.hasCompany) return false;
  if (s.byHand) return !(s.mine && s.status === "confirmed");
  if (s.status === "no_owner") return true;
  return !s.mine && (s.status === "probable" || s.wasConfirmed);
}

export function classifySite(f: SiteFacts): { status: MatchStatus; reason: string } {
  if (f.isDirectory) {
    return { status: "discarded", reason: "Fórum, revista ou diretório" };
  }
  if (f.incomplete && f.onSite === "none" && f.onOtherPages === "none") {
    return f.evidence !== "none" || f.source === "known" || f.source === "manual" || f.source === "ads"
      ? { status: "probable", reason: "O site limitou a leitura; falta confirmar o nome" }
      : { status: "discarded", reason: "O site limitou a leitura e não há indício do nome" };
  }
  if (f.state !== "open") {
    if (f.state === "locked" && f.isShopify && f.source === "google" && f.evidence === "full") {
      return {
        status: "confirmed",
        reason: "Loja Shopify com password; o Google mostra o nome completo",
      };
    }
    if (f.evidence !== "none" || f.source === "known" || f.source === "manual" || f.source === "ads") {
      const why =
        f.state === "locked" ? "Loja com password" : f.state === "closed" ? "Loja fechada" : "Site não abre";
      const from = f.source === "google" ? "Google" : f.source === "known" ? "sync anterior" : f.source === "manual" ? "adicionada à mão" : f.source === "ads" ? "Google Ads" : "uma lista";
      return { status: "probable", reason: `${why}; nome veio de: ${from}` };
    }
    return { status: "discarded", reason: "Não abre e sem indício do nome" };
  }
  if (!f.sells) return { status: "discarded", reason: "O site não é uma loja" };
  if (f.onSite === "full") {
    return { status: "confirmed", reason: "Nome completo nas páginas da loja" };
  }
  if (f.onSite === "partial") {
    return { status: "probable", reason: "Só aparece parte do nome" };
  }
  if (f.onOtherPages !== "none") {
    return { status: "probable", reason: "Nome fora das páginas legais" };
  }
  if (f.source === "ads") {
    return { status: "probable", reason: "É a anunciante da loja no Google Ads; o site não mostra o nome" };
  }
  if (f.source === "manual") {
    return { status: "probable", reason: "Adicionada à mão; nome não encontrado" };
  }
  return { status: "discarded", reason: "O nome não aparece no site" };
}
