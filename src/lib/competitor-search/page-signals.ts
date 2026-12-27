/**
 * Sinais lidos do HTML de um site: texto, links legais, loja/fechada, moeda…
 * Módulo puro (sem rede nem BD).
 */
import * as cheerio from "cheerio";
import type { PageKind } from "@/lib/competitor-search/legal-names";

const BLOCK_TAGS =
  "p,div,li,ul,ol,h1,h2,h3,h4,h5,h6,td,th,tr,table,section,article,header,footer,address,dt,dd,br,hr,option,label,button";
const MAX_TEXT = 200_000;

/** Texto visível com uma linha por bloco — «LLC» e a morada não ficam colados. */
export function htmlToText(html: string, selfHost?: string): string {
  const $ = cheerio.load(html);
  $("script,style,noscript,svg,template,iframe").remove();
  // Links externos: o domínio interessa como pista mesmo que o texto seja a marca
  $("a[href^='http']").each((_, el) => {
    try {
      const h = new URL($(el).attr("href")!).hostname.replace(/^www\./, "");
      if (h && h !== selfHost && !$(el).text().toLowerCase().includes(h)) {
        $(el).append(`\n${h}\n`);
      }
    } catch {
      /* href inválido */
    }
  });
  $(BLOCK_TAGS).each((_, el) => {
    $(el).before("\n").after("\n");
  });
  return $("body")
    .text()
    .replace(/[\u200b-\u200f\ufeff\u00ad]/g, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n[\s\n]*/g, "\n")
    .trim()
    .slice(0, MAX_TEXT);
}

const KIND_PATTERNS: Array<[PageKind, RegExp]> = [
  ["impressum", /impressum|imprint|colofon|colophon|tiraz|tiráž/i],
  ["legal", /legal[-_ ]?notice|legal[-_ ]?info|mentions[-_ ]?l[eé]gales|aviso[-_ ]?legal|note[-_ ]?legali|informa[cç][oõ]es[-_ ]?legais|company[-_ ]?information|unternehmens|juridi|bedrijfsgegevens|\/legal\b/i],
  ["terms", /terms|\bagb\b|\/agb|gesch[aä]ftsbedingungen|nutzungsbedingungen|conditions[-_ ]?g[eé]n[eé]rales|\bcgv\b|voorwaarden|condiciones|termini|condizioni|termos|regulamin|villkor|vilkår|ehdot/i],
  ["privacy", /privacy|datenschutz|confidentialit|privacidad|privacidade|integritet|personvern|privatliv|tietosuoja|prywatno/i],
  ["refund", /refund|return|widerruf|r[uü]ckgabe|retour|remboursement|devoluci|reembolso|rimborso|resi\b|devolu[cç]/i],
  ["contact", /contact|kontakt|contacto|contatti|contato/i],
  ["about", /about|[uü]ber[-_ ]?uns|ueber-uns|over[-_ ]?ons|[aà][-_ ]?propos|qui[-_ ]?sommes|sobre|chi[-_ ]?siamo|quienes|om[-_ ]?oss/i],
];

export function pageKindFromUrl(url: string, label = ""): PageKind | null {
  let path = url;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    /* já é um path */
  }
  if (path === "/" || path === "") return "home";
  for (const [kind, re] of KIND_PATTERNS) {
    if (re.test(path)) return kind;
  }
  for (const [kind, re] of KIND_PATTERNS) {
    if (label && label.length < 60 && re.test(label)) return kind;
  }
  return null;
}

/** Links da página inicial para aviso legal, termos, privacidade, etc. */
export function findLegalLinks(
  html: string,
  baseUrl: string,
): Array<{ kind: PageKind; url: string }> {
  const $ = cheerio.load(html);
  const base = new URL(baseUrl);
  const bare = (h: string) => h.replace(/^www\./, "");
  const seen = new Set<string>();
  const perKind = new Map<PageKind, number>();
  const out: Array<{ kind: PageKind; url: string }> = [];
  $("a[href]").each((_, el) => {
    try {
      const u = new URL($(el).attr("href")!, base);
      if (!/^https?:$/.test(u.protocol) || bare(u.hostname) !== bare(base.hostname)) return;
      u.hash = "";
      if (/\/(products|collections|cart|account|blogs|search)\b/i.test(u.pathname)) return;
      const kind = pageKindFromUrl(u.toString(), $(el).text().trim());
      if (!kind || kind === "home") return;
      const key = u.pathname.replace(/\/$/, "");
      const n = perKind.get(kind) ?? 0;
      if (seen.has(key) || n >= 2) return;
      seen.add(key);
      perKind.set(kind, n + 1);
      out.push({ kind, url: u.toString() });
    } catch {
      /* href inválido */
    }
  });
  return out;
}

export function isShopifyHtml(html: string): boolean {
  return /cdn\.shopify\.com|\/cdn\/shop\/|Shopify\.(?:theme|shop|routes)|myshopify\.com|shopify-section|shopify-digital-wallet/i.test(
    html,
  );
}

/** O site vende alguma coisa? (carrinho, produtos, preço estruturado) */
export function sellsSomething(html: string): boolean {
  if (isShopifyHtml(html)) return true;
  if (/woocommerce|add_to_cart_button|wc-block|prestashop|magento|Mage\.Cookies|bigcommerce|shopware|ecwid|lightspeed|ccv-shop|wixstores|squarespace-commerce/i.test(html)) {
    return true;
  }
  if (/"@type"\s*:\s*"(?:Product|Offer|AggregateOffer|OnlineStore)"/i.test(html)) return true;
  if (/property=["']og:type["'][^>]*content=["'](?:og:)?product/i.test(html)) return true;
  if (/(?:id|class|name|data-[\w-]+)=["'][^"']*(?:add[-_]?to[-_]?(?:cart|bag|basket)|mini-?cart|cart-(?:drawer|count|icon))/i.test(html)) {
    return true;
  }
  return /href=["'][^"']*\/(?:cart|basket|checkout|warenkorb|winkelwagen|winkelmand|panier|carrito|cesta|carrello|carrinho|koszyk|kosik|varukorg|indkobskurv|handlekurv|ostoskori)(?:[/?"'.])/i.test(
    html,
  );
}

export function isPasswordPage(finalUrl: string, html: string): boolean {
  try {
    if (/^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/password\/?$/i.test(new URL(finalUrl).pathname)) return true;
  } catch {
    /* */
  }
  return isShopifyHtml(html) && /<form[^>]+action=["'][^"']*\/password["']/i.test(html);
}

export function isClosedStore(status: number, html: string): boolean {
  if (/this (?:shop|store) is (?:currently )?unavailable|shop is currently unavailable|store is (?:permanently )?closed|domain (?:is|may be) for sale|buy this domain|this domain is parked/i.test(html)) {
    return true;
  }
  return status === 402;
}

export type StoreMeta = {
  brandName: string | null;
  lang: string | null;
  currency: string | null;
};

export function readStoreMeta(html: string): StoreMeta {
  const $ = cheerio.load(html);
  const currency =
    html.match(/Shopify\.currency\s*=\s*\{[^}]*"active"\s*:\s*"([A-Z]{3})"/)?.[1] ??
    $('meta[property="og:price:currency"],meta[property="product:price:currency"]').first().attr("content") ??
    html.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/)?.[1] ??
    null;
  const title = $("title").first().text().replace(/\s+/g, " ").trim();
  return {
    brandName:
      $('meta[property="og:site_name"]').attr("content")?.trim().slice(0, 80) ||
      title.split(/\s[|–—-]\s/)[0]?.slice(0, 80) ||
      null,
    lang: $("html").attr("lang")?.trim() || null,
    currency: currency?.toUpperCase() ?? null,
  };
}

/** Fóruns, revistas e diretórios têm muitas empresas ou um motor de fórum. */
export function looksLikeForum(url: string, html: string): boolean {
  return (
    /forum|community|\/threads?\/|\/topic\//i.test(url) ||
    /name=["']generator["'][^>]*(?:phpbb|vbulletin|discourse|mybb|xenforo|simple machines)/i.test(html)
  );
}
