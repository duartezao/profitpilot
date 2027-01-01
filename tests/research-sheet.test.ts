import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { facetFilter, facetOptions, toggleChoice } from "@/lib/facets";
import { nicheCategories } from "@/lib/competitor-search/filters";
import type { MapData } from "@/lib/competitor-search/map-types";
import { publicEntries, publicFacebookData, publicMapData } from "@/lib/competitor-search/share-rules";
import type { ResearchItemView } from "@/lib/research";
import { cellDate, cellDomain, cellNumber, cellText, parseSheet, SheetError, sheetIdFrom } from "@/lib/research-sheet/parse";
import {
  appStatus, buildStores, filterFacebook, kpiLabel, marketCountries, NO_FB_FILTERS, storeState,
  type FbItem, type FbStoreRow,
} from "@/lib/research-sheet/view";
import { readMarkets } from "@/lib/research-sheet/markets";
import {
  listUnified, NO_UNIFIED_FILTERS, unifyStores, type UnifiedFilters, type UnifiedSort, type UnifiedStore,
} from "@/lib/research-sheet/unified";

const STORES = ["Loja", "Domínio", "Mercado", "Nicho", "Anúncios ativos", "Estado"];
const ITEMS = (link: string) => ["ID", "Categoria", "Loja (domínio)", link, "Status", "Reach", "Ainda ativa?", "Género", "Data encontrada"];
const tabs = () => ({
  stores: [STORES, ["Loja A", "https://www.Loja-A.com/", "UK", "Joalharia", 12, "Activa"], [null, null]] as unknown[][],
  collections: [
    ITEMS("Link coleção"),
    ["C-0001", "Anéis", "loja-a.com", "https://loja-a.com/collections/a", "Nova", 109000, "Sim", "F", 46351],
    ["C-0002"],
  ] as unknown[][],
  products: [ITEMS("Link produto"), ["P-0001", "Colar", "", "https://loja-b.de/products/c", "Winner", "1,2M", "Não", "Homem", "25/12/2026"]] as unknown[][],
});

describe("folha: células", () => {
  it("lê texto", () => {
    assert.equal(cellText(" x "), "x");
    assert.equal(cellText(12), "12");
    assert.equal(cellText(undefined), "");
  });
  it("lê números, também escritos como texto", () => {
    assert.equal(cellNumber(158.5), 158.5);
    assert.equal(cellNumber("109K"), 109000);
    assert.equal(cellNumber("1,2M"), 1200000);
    assert.equal(cellNumber("1.234.567"), 1234567);
    assert.equal(cellNumber("212,818,504"), 212818504);
    assert.equal(cellNumber("49,90"), 49.9);
    for (const v of ["n/d", "", null, -3, "30-65"]) assert.equal(cellNumber(v), null);
  });
  it("lê datas sem mudar o dia", () => {
    for (const v of [46381, 46381.9, "25/12/2026", "2026-12-25 00:00:00"]) {
      assert.equal(cellDate(v)?.toISOString(), "2026-12-25T12:00:00.000Z");
    }
    assert.equal(cellDate("31/02/2026"), null);
    assert.equal(cellDate("n/d"), null);
    assert.equal(cellDate(49.9), null);
  });
  it("lê domínios", () => {
    assert.equal(cellDomain("https://www.Loja.com/x?y"), "loja.com");
    assert.equal(cellDomain("sem domínio"), "");
  });
});

describe("folha: separadores", () => {
  it("encontra as colunas pelo nome, em qualquer ordem e com linhas antes", () => {
    const t = tabs();
    t.stores = [["Título"], ...t.stores.map((r) => [...r].reverse())];
    const { stores, items } = parseSheet(t);
    assert.equal(stores.length, 1);
    assert.equal(stores[0]!.domain, "loja-a.com");
    assert.equal(stores[0]!.activeAds, 12);
    assert.equal(items[0]!.foundAt?.toISOString().slice(0, 10), "2026-11-25");
    assert.deepEqual(items.map((i) => [i.ref, i.kind, i.domain, i.reach, i.stillActive, i.gender]), [
      ["C-0001", "collection", "loja-a.com", 109000, true, "female"],
      ["P-0001", "product", "loja-b.de", 1200000, false, "male"],
    ]);
  });
  it("recusa uma folha sem colunas ou vazia, para não apagar nada", () => {
    const noColumn = tabs();
    noColumn.collections[0]![4] = "Outra";
    assert.throws(() => parseSheet(noColumn), (e) => e instanceof SheetError && /Status.*COLEÇÕES/.test(e.message));
    assert.throws(() => parseSheet({ ...tabs(), products: [ITEMS("Link produto")] }), SheetError);
    assert.throws(() => parseSheet({ ...tabs(), stores: [] }), SheetError);
  });
  it("só aceita folhas do Google", () => {
    const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
    assert.equal(sheetIdFrom(`https://docs.google.com/spreadsheets/d/${id}/edit?gid=1#gid=1`), id);
    assert.equal(sheetIdFrom(`https://docs.google.com/spreadsheets/u/0/d/${id}/edit`), id);
    for (const bad of ["", "https://exemplo.pt/d/" + id, "../../x", "https://docs.google.com/spreadsheets/d/../x"]) {
      assert.equal(sheetIdFrom(bad), null);
    }
  });
});

describe("Facebook Competitors", () => {
  const item = (o: Partial<FbItem>): FbItem => ({
    id: o.ref ?? "1", ref: "C-1", kind: "collection", name: "Anéis", host: "a.com", link: "", adLink: "", reach: 10,
    activeDays: 1, storeAds: 5, monthlyVisits: 9, market: "IT", niche: "Joalharia", model: "DROP", kpi: "A bater",
    kpiRatio: 2, status: "Nova", active: true, trend: "", price: null, targetStore: "", foundAt: "", ...o,
  });
  const row = (o: Partial<FbStoreRow>): FbStoreRow => ({
    host: "a.com", name: "", market: "UK", niche: "Joalharia", model: "DROP", signals: "", productCount: null,
    activeAds: 120, monthlyVisits: null, age: "", bestCategory: "", priceRange: "", state: "Activa", checkedAt: null,
    notes: "", ...o,
  });

  it("traduz os valores da folha", () => {
    assert.deepEqual(marketCountries("Multi (DE/NL/UK)"), ["DE", "NL", "GB"]);
    assert.deepEqual(marketCountries("ES / LATAM"), ["ES"]);
    assert.deepEqual(marketCountries("FIN"), ["FI"]);
    for (const none of ["Multi", "EU", ""]) assert.deepEqual(marketCountries(none), []);
    assert.deepEqual(nicheCategories("Home & Decor / General Fashion"), ["Moda", "Casa"]);
    assert.deepEqual(nicheCategories("Quilted Bags & Home"), ["Malas", "Casa"]);
    assert.deepEqual(nicheCategories("Saúde & Wellness"), ["Saúde e bem-estar"]);
    assert.deepEqual(nicheCategories("Geral"), ["Outros"]);
    assert.equal(storeState("Activa"), "Ativa");
    assert.equal(kpiLabel("QUASE A BATER"), "Quase a bater");
    assert.deepEqual(["Nova", "Observação", "Em criativos", "Winner", "Inativa", "Morta"].map(appStatus), [
      "new", "shortlist", "testing", "winner", "rejected", "rejected",
    ]);
  });
  it("junta o PR à loja e mostra lojas que só estão no PR", () => {
    const stores = buildStores(
      [row({}), row({ host: "b.com", state: "Vigiar" }), row({ host: "c.com", state: "Inactiva" }), row({ host: "d.com" })],
      [item({}), item({ ref: "P-1", kind: "product", host: "nova.com", kpi: "Abaixo" }), item({ ref: "C-9", host: "d.com", active: false })],
    );
    assert.deepEqual(stores.map((s) => [s.host, s.tone, s.listed]), [
      ["a.com", "winning", true], ["b.com", "watch", true], ["c.com", "off", true], ["d.com", "active", true], ["nova.com", "active", false],
    ]);
    assert.deepEqual(stores[0]!.countries, ["GB", "IT"]);
  });
  it("filtra lojas e, dentro delas, só o PR que cumpre o filtro", () => {
    const stores = buildStores([row({}), row({ host: "b.com", market: "DE" })], [
      item({ ref: "C-1" }), item({ ref: "C-2", market: "FR", name: "Botas" }),
    ]);
    const italy = filterFacebook(stores, { ...NO_FB_FILTERS, market: ["IT"] }, "");
    assert.deepEqual([italy.stores.length, italy.items.map((i) => i.ref)], [1, ["C-1"]]);
    assert.deepEqual(filterFacebook(stores, NO_FB_FILTERS, "bótas").items.map((i) => i.ref), ["C-2"]);
    assert.equal(filterFacebook(stores, NO_FB_FILTERS, "a.com").items.length, 2);
    assert.equal(filterFacebook(stores, { ...NO_FB_FILTERS, ads: ["100"] }, "").stores.length, 2);
    assert.equal(filterFacebook(stores, { ...NO_FB_FILTERS, pr: ["none"] }, "").stores[0]!.host, "b.com");
  });
});

describe("filtros com várias opções", () => {
  it("conta com os outros filtros e põe o desconhecido no fim", () => {
    const list = [{ a: "x", b: "1" }, { a: "?", b: "1" }, { a: "?", b: "2" }];
    const { items, counts } = facetFilter(list, ["a", "b"] as const, { a: [], b: ["1"] }, (i) => ({ a: [i.a], b: [i.b] }));
    assert.equal(items.length, 2);
    assert.deepEqual([...counts.a], [["x", 1], ["?", 1]]);
    assert.deepEqual(facetOptions(new Map([["?", 9], ["x", 1]]), ["z"], (v) => v, { last: ["?"] }).map((o) => o.value), ["z", "x", "?"]);
    assert.deepEqual(toggleChoice({ a: ["x"] }, "a", "y", true), { a: ["y"] });
    assert.deepEqual(toggleChoice({ a: ["x"] }, "a", "x"), { a: [] });
  });
});

describe("lista única e link público", () => {
  const google = {
    companies: [{ id: "c", name: "Empresa LLC", ownerName: "Dono", lastSearchedAt: null, nextSyncAt: null }],
    stores: [
      { host: "so-google.com", brandName: null, companyIds: ["c"], country: "DE", niche: "Moda (Mulher)", adsKnown: true, activeAdCount: 5, state: "open", advertisers: [], notes: null, reason: null },
      { host: "duas.com", brandName: null, companyIds: [], country: "FR", niche: "Joalharia (Mulher)", adsKnown: true, activeAdCount: 9, state: "open", advertisers: [], notes: null, reason: null },
      { host: "sem-dados.com", brandName: null, companyIds: [], country: null, niche: null, adsKnown: false, activeAdCount: 0, state: null, advertisers: [], notes: null, reason: null },
    ],
  } as unknown as MapData;
  const row = (host: string, over: Partial<FbStoreRow>): FbStoreRow => ({
    host, name: "", market: "", niche: "", model: "", signals: "", productCount: null, activeAds: null,
    monthlyVisits: null, age: "", bestCategory: "", priceRange: "", state: "Activa", checkedAt: null, notes: "nota interna", ...over,
  });
  const facebook = {
    stores: [
      row("duas.com", { name: "Duas", market: "IT", niche: "Home & Decor", activeAds: 50000 }),
      row("so-facebook.com", { name: "Só Facebook", market: "DE", niche: "General Fashion", activeAds: 70000, state: "Inativa" }),
    ],
    items: [],
  };
  const all = unifyStores(google, facebook);
  const hosts = (f: Partial<UnifiedFilters>, q = "", sort: UnifiedSort = "mixed") =>
    listUnified(all, { ...NO_UNIFIED_FILTERS, ...f }, q, sort).stores.map((s) => s.host);

  it("uma loja que está nos dois lados aparece uma vez, com os dois números", () => {
    assert.equal(all.length, 4);
    const s = all.find((x) => x.host === "duas.com")!;
    assert.deepEqual([s.google, s.facebook, s.googleAds, s.facebookAds], [true, true, 9, 50000]);
    assert.deepEqual(s.countries, ["IT", "FR"]);
    assert.deepEqual(s.niches, ["Casa", "Joalharia"]);
    assert.equal(all.find((x) => x.host === "sem-dados.com")!.googleAds, null);
  });
  it("o mesmo nicho apanha lojas dos dois lados", () => {
    assert.deepEqual(hosts({ niche: ["Moda"] }).sort(), ["so-facebook.com", "so-google.com"]);
    assert.deepEqual(hosts({ source: ["both"] }), ["duas.com"]);
    assert.deepEqual(hosts({ source: ["google"], market: ["DE"] }), ["so-google.com"]);
  });
  it("mistura os lados e deixa as inativas para o fim", () => {
    assert.deepEqual(hosts({}), ["duas.com", "so-google.com", "sem-dados.com", "so-facebook.com"]);
    assert.deepEqual(hosts({}, "", "facebook").slice(0, 2), ["so-facebook.com", "duas.com"]);
    assert.deepEqual(hosts({}, "dono"), ["so-google.com"]);
  });
  it("o link público não leva notas, donos, ângulos nem a loja de destino", () => {
    const item = { id: "1", kind: "product", name: "Colar", host: "duas.com", targetStore: "Loja Nossa", market: "", niche: "", kpi: "", active: true } as unknown as FbItem;
    const fb = publicFacebookData({ ...facebook, items: [item] });
    const entry = { id: "1", name: "Colar", notes: "nota interna", angle: "ângulo secreto", createdByName: "Membro" } as unknown as ResearchItemView;
    const out = JSON.stringify([fb, publicEntries([entry]), unifyStores(publicMapData(google, false), fb)]);
    for (const secret of ["nota interna", "Loja Nossa", "ângulo secreto", "Membro", "Dono"]) assert.ok(!out.includes(secret), secret);
    assert.ok(out.includes("Colar"));
  });
});

describe("mercados", () => {
  const make = (country: string, n: number, over: Partial<UnifiedStore> = {}): UnifiedStore[] =>
    Array.from({ length: n }, (_, i) => ({
      host: `${country}${i}.com`, name: "", google: true, facebook: false, googleAds: 20, facebookAds: null,
      countries: [country], niches: ["Moda"], companies: [], collections: 0, products: 0, winning: false,
      state: "Ativa", rank: i, ...over,
    }));
  const reading = (stores: UnifiedStore[], niche?: string) =>
    Object.fromEntries(readMarkets(stores, niche).map((m) => [m.country, m.reading]));

  it("compara as lojas com o tamanho do país e com o que vende", () => {
    const stores = [
      ...make("IE", 40), ...make("FR", 120), ...make("DE", 60), ...make("IT", 50, { googleAds: 0 }), ...make("GR", 3),
    ];
    assert.deepEqual(reading(stores), { FR: "middle", DE: "opportunity", IT: "middle", IE: "crowded", GR: "few" });
  });
  it("não conta lojas inativas e sabe dizer que não sabe", () => {
    const [m] = readMarkets([...make("PT", 9, { googleAds: null }), ...make("PT", 5, { state: "Inativa" })]);
    assert.equal(m!.stores, 9);
    assert.equal(m!.strong, null);
  });
  it("filtra por nicho", () => {
    assert.deepEqual(readMarkets([...make("PT", 2), ...make("ES", 1, { niches: ["Casa"] })], "Casa").map((m) => m.country), ["ES"]);
  });
});
