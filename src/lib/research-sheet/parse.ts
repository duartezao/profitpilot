/** Lê as linhas da folha «PR Coleções» (puro). As colunas encontram-se pelo nome, não pela posição. */

export const SHEET_TABS = { stores: "LOJAS", collections: "COLEÇÕES", products: "PRODUTOS" } as const;
export type TabKey = keyof typeof SHEET_TABS;
export type SheetTabs = Record<TabKey, unknown[][]>;

export type SheetStore = {
  domain: string;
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
  checkedAt: Date | null;
  notes: string;
};

export type SheetItem = {
  ref: string;
  kind: "product" | "collection";
  name: string;
  domain: string;
  link: string;
  adLink: string;
  market: string;
  niche: string;
  gender: "female" | "male" | "unisex" | "unknown";
  foundAt: Date | null;
  reach: number | null;
  activeDays: number | null;
  storeAds: number | null;
  monthlyVisits: number | null;
  kpiState: string;
  /** 1 = 100% do KPI. */
  kpiRatio: number | null;
  trend: string;
  price: number | null;
  model: string;
  status: string;
  targetStore: string;
  stillActive: boolean | null;
  checkedAt: Date | null;
  notes: string;
};

/** Mensagem para mostrar a quem usa a app. */
export class SheetError extends Error {}

export function sheetIdFrom(input: string): string | null {
  const text = input.trim();
  const id = text.match(/^(?:https:\/\/)?docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)/)?.[1] ?? text;
  return /^[\w-]{25,100}$/.test(id) ? id : null;
}

const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** As células chegam com o valor por formatar: texto, número ou nada. As datas são números. */
export const cellText = (v: unknown): string => (v == null ? "" : String(v).trim());

/** Números da folha; também aceita «109K», «1,2M», «1.234.567» e «49,90» escritos como texto. */
export function cellNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : null;
  const m = cellText(v).replace(/[€$£\s]/g, "").match(/^~?(\d[\d.,]*)([kKmM])?$/);
  if (!m) return null;
  const digits = m[1]!;
  const grouped = /^\d{1,3}([.,]\d{3})+$/.test(digits) && !m[2];
  const n = Number(grouped ? digits.replace(/[.,]/g, "") : digits.replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return n * (m[2] ? (/k/i.test(m[2]) ? 1e3 : 1e6) : 1);
}

/** Meio-dia UTC: o dia é o mesmo em qualquer fuso onde a app corra. */
export function cellDate(v: unknown): Date | null {
  // Dias desde 30/12/1899, como no Excel (25569 = 1/1/1970)
  if (typeof v === "number") {
    return v > 36_526 && v < 73_051 ? new Date((Math.floor(v) - 25_569) * 86_400_000 + 43_200_000) : null;
  }
  const text = cellText(v);
  const pt = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const [y, m, d] = pt ? [pt[3], pt[2], pt[1]] : iso ? [iso[1], iso[2], iso[3]] : [];
  if (!y) return null;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 12));
  return date.getUTCMonth() === Number(m) - 1 ? date : null;
}

const count = (v: unknown) => {
  const n = cellNumber(v);
  return n === null ? null : Math.round(n);
};

export function cellDomain(v: unknown): string {
  const host = cellText(v).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#\s]/)[0]!;
  return /^[\p{L}\d-]+(\.[\p{L}\d-]+)+$/u.test(host) ? host : "";
}

/** «5-12» pode ter sido guardado pela folha como uma data: nesse caso não se mostra. */
const priceRange = (v: unknown) => (typeof v === "number" && v > 10_000 ? "" : cellText(v));

const httpLink = (v: unknown) => {
  const text = cellText(v);
  return /^https?:\/\/\S+$/i.test(text) ? text : "";
};

type Row = (column: string) => unknown;

/** Linhas a seguir ao cabeçalho. Sem uma coluna obrigatória a folha não é lida: nada se apaga por engano. */
function rowsOf(tab: unknown[][], tabName: string, required: string[], optional: string[]): Row[] {
  const wanted = required.map(plain);
  const at = tab.slice(0, 15).findIndex((r) => {
    const names = Array.from(r ?? [], (c) => plain(cellText(c)));
    return names.includes(wanted[0]!) && names.includes(wanted[1]!);
  });
  const header = at < 0 ? [] : Array.from(tab[at]!, (c) => plain(cellText(c)));
  const index = new Map([...required, ...optional].map((c) => [c, header.indexOf(plain(c))]));
  const missing = required.filter((c) => index.get(c)! < 0);
  if (missing.length > 0) {
    throw new SheetError(`Falta a coluna «${missing[0]}» no separador ${tabName} da folha.`);
  }
  return tab.slice(at + 1).map((r) => (column: string) => {
    const i = index.get(column) ?? -1;
    return i < 0 ? undefined : r?.[i];
  });
}

function parseStores(tab: unknown[][]): SheetStore[] {
  const rows = rowsOf(tab, SHEET_TABS.stores, ["Domínio", "Mercado", "Estado"], [
    "Loja", "Nicho", "Modelo", "Sinais drop", "Nº produtos", "Anúncios ativos", "Visitas/mês", "Idade loja",
    "Melhor categoria", "Faixa preço", "Última verificação", "Notas",
  ]);
  const out = new Map<string, SheetStore>();
  for (const row of rows) {
    const domain = cellDomain(row("Domínio"));
    if (!domain) continue;
    out.set(domain, {
      domain,
      name: cellText(row("Loja")),
      market: cellText(row("Mercado")),
      niche: cellText(row("Nicho")),
      model: cellText(row("Modelo")),
      signals: cellText(row("Sinais drop")),
      productCount: count(row("Nº produtos")),
      activeAds: count(row("Anúncios ativos")),
      monthlyVisits: count(row("Visitas/mês")),
      age: cellText(row("Idade loja")),
      bestCategory: cellText(row("Melhor categoria")),
      priceRange: priceRange(row("Faixa preço")),
      state: cellText(row("Estado")),
      checkedAt: cellDate(row("Última verificação")),
      notes: cellText(row("Notas")),
    });
  }
  return [...out.values()];
}

function parseGender(text: string): SheetItem["gender"] {
  const t = plain(text);
  if (/unissex/.test(t)) return "unisex";
  if (t === "f" || /mulher/.test(t)) return "female";
  return t === "m" || /homem/.test(t) ? "male" : "unknown";
}

function parseItems(tab: unknown[][], kind: SheetItem["kind"]): SheetItem[] {
  const linkColumn = kind === "collection" ? "Link coleção" : "Link produto";
  const rows = rowsOf(
    tab,
    kind === "collection" ? SHEET_TABS.collections : SHEET_TABS.products,
    ["ID", "Categoria", "Loja (domínio)", linkColumn, "Status"],
    [
      "Data encontrada", "Nicho", "Género", "Mercado", "Link anúncio (Ads Library)", "Anúncios ativos da loja", "Reach",
      "Dias ativos", "% do KPI", "Estado KPI", "Visitas/mês loja", "Google Trends", "Preço concorrente (€)",
      "Modelo loja", "Loja destino", "Última verificação", "Ainda ativa?", "Notas",
    ],
  );
  const out = new Map<string, SheetItem>();
  for (const row of rows) {
    const ref = cellText(row("ID"));
    const name = cellText(row("Categoria"));
    const link = httpLink(row(linkColumn));
    const domain = cellDomain(row("Loja (domínio)")) || cellDomain(link);
    // A folha dá um ID às linhas por fórmula: sem nome nem loja ainda não é uma entrada
    if (!ref || (!name && !domain)) continue;
    const active = plain(cellText(row("Ainda ativa?")));
    out.set(ref, {
      ref,
      kind,
      name: name || domain,
      domain,
      link,
      adLink: httpLink(row("Link anúncio (Ads Library)")),
      market: cellText(row("Mercado")),
      niche: cellText(row("Nicho")),
      gender: parseGender(cellText(row("Género"))),
      foundAt: cellDate(row("Data encontrada")),
      reach: count(row("Reach")),
      activeDays: count(row("Dias ativos")),
      storeAds: count(row("Anúncios ativos da loja")),
      monthlyVisits: count(row("Visitas/mês loja")),
      kpiState: cellText(row("Estado KPI")),
      kpiRatio: cellNumber(row("% do KPI")),
      trend: cellText(row("Google Trends")),
      price: cellNumber(row("Preço concorrente (€)")),
      model: cellText(row("Modelo loja")),
      status: cellText(row("Status")),
      targetStore: cellText(row("Loja destino")),
      stillActive: active === "sim" ? true : active === "nao" ? false : null,
      checkedAt: cellDate(row("Última verificação")),
      notes: cellText(row("Notas")),
    });
  }
  return [...out.values()];
}

export function parseSheet(tabs: SheetTabs): { stores: SheetStore[]; items: SheetItem[] } {
  const stores = parseStores(tabs.stores);
  const collections = parseItems(tabs.collections, "collection");
  const products = parseItems(tabs.products, "product");
  for (const [list, tab] of [
    [stores, SHEET_TABS.stores],
    [collections, SHEET_TABS.collections],
    [products, SHEET_TABS.products],
  ] as const) {
    if (list.length === 0) throw new SheetError(`O separador ${tab} da folha está vazio.`);
  }
  return { stores, items: [...collections, ...products] };
}
