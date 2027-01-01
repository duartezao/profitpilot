import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { applyFilters, companyMatches, nicheAudiences, nicheCategories, NO_CAMPAIGN, NO_FILTERS, toggleFilter, UNKNOWN } from "@/lib/competitor-search/filters";
import { geoContains } from "d3-geo";
import { feature } from "topojson-client";
import { storePositions, type CountryShape } from "@/lib/competitor-search/geo";
import type { MapStore } from "@/lib/competitor-search/map-types";
import {
  companyKey,
  extractLegalNames,
  isGenericCompanyName,
  matchName,
  normalizeForMatch,
  rankOwners,
} from "@/lib/competitor-search/legal-names";
import {
  findLegalLinks,
  htmlToText,
  isPasswordPage,
  sellsSomething,
} from "@/lib/competitor-search/page-signals";
import { Breaker, isRateLimited, Pace, retryAfterMs } from "@/lib/competitor-search/pace";
import {
  findAddressNearName,
  resolveHeadquarters,
  resolveMarket,
} from "@/lib/competitor-search/places";
import {
  buildQueries,
  classifySite,
  findLeads,
  isExcludedHost,
  keepsCompany,
  mergeHits,
  parseSearchInput,
  type SiteFacts,
} from "@/lib/competitor-search/rules";
import { isPublicAddress } from "@/lib/competitor-search/safe-fetch";
import { isShareSlug, publicMapData, shareName } from "@/lib/competitor-search/share-rules";

const NAME = "Nordlicht Commerce LLC";
const names = (t: string) => extractLegalNames(t).map((n) => n.name);

describe("nomes legais", () => {
  it("normaliza variantes para a mesma chave", () => {
    assert.equal(companyKey("Nordlicht Commerce, L.L.C."), companyKey(NAME));
    assert.equal(companyKey("Lumen B.V."), "LUMEN BV");
    assert.equal(companyKey("Foo Limited"), companyKey("FOO Ltd."));
  });

  it("extrai só o nome, sem a frase à volta", () => {
    assert.deepEqual(names("This website is operated by Nordlicht Commerce LLC."), [NAME]);
    assert.deepEqual(names("THIS WEBSITE IS OPERATED BY NORDLICHT COMMERCE LLC"), ["NORDLICHT COMMERCE LLC"]);
    assert.deepEqual(names("Eloise New York is a trade name of Cavaleirus LLC"), ["Cavaleirus LLC"]);
    assert.deepEqual(names("© 2026 Lumen Trading B.V."), ["Lumen Trading B.V."]);
    assert.deepEqual(names("Betreiber: Müller & Söhne GmbH"), ["Müller & Söhne GmbH"]);
    assert.deepEqual(names("Empresa: Casa Azul Unipessoal Lda"), ["Casa Azul Unipessoal Lda"]);
    assert.deepEqual(names("contact Acme, Inc. today"), ["Acme Inc."]);
  });

  it("ignora plataformas, nomes genéricos e texto promocional", () => {
    assert.deepEqual(names("Shopify Inc. and PayPal (Europe) S.à r.l. and Klarna Bank AB and Google LLC"), []);
    assert.deepEqual(names("EXTRA RABATT GRATIS VERSAND MIT DER POST AB"), []);
    assert.deepEqual(names("Norway. WE WILL REVIEW YOUR OBJECTION AS SOON AS POSSIBLE"), []);
    assert.deepEqual(names("Our Summer Limited Edition is here"), []);
    assert.equal(isGenericCompanyName("INTERNATIONAL LIMITED"), true);
    assert.equal(isGenericCompanyName(NAME), false);
  });

  it("distingue nome completo, parcial e ausente", () => {
    const m = (t: string) => matchName(normalizeForMatch(t), NAME);
    assert.equal(m("by NORDLICHT COMMERCE, L.L.C. in"), "full");
    assert.equal(m("Nordlicht Commerce team"), "partial");
    assert.equal(m("Nordlicht Commerces LLC"), "none");
  });

  it("o Impressum pesa mais do que a página inicial", () => {
    const owners = rankOwners([
      { kind: "home", url: "/", text: "Other Brand GmbH\nOther Brand GmbH" },
      { kind: "impressum", url: "/impressum", text: "Nordlicht Commerce LLC\n30 N Gould St" },
    ]);
    assert.equal(owners[0]?.name, NAME);
  });
});

describe("páginas", () => {
  it("separa blocos para o nome não colar à morada", () => {
    const text = htmlToText("<body><p>Nordlicht Commerce LLC</p><p>5830 E 2nd St</p><style>@media</style></body>");
    assert.equal(text, "Nordlicht Commerce LLC\n5830 E 2nd St");
  });

  it("encontra páginas legais e ignora produtos e outros sites", () => {
    const links = findLegalLinks(
      '<a href="/pages/impressum">Impressum</a><a href="/products/legal-pad">x</a><a href="https://b.com/privacy">p</a><a href="/policies/refund-policy#x">r</a>',
      "https://a.com/",
    );
    assert.deepEqual(links, [
      { kind: "impressum", url: "https://a.com/pages/impressum" },
      { kind: "refund", url: "https://a.com/policies/refund-policy" },
    ]);
  });

  it("reconhece lojas e páginas com password", () => {
    assert.equal(sellsSomething('<a href="/warenkorb">Korb</a>'), true);
    assert.equal(sellsSomething('<link href="https://cdn.shopify.com/x.css">'), true);
    assert.equal(sellsSomething("<p>Blog sobre carrinhos</p>"), false);
    assert.equal(isPasswordPage("https://a.com/password", ""), true);
    assert.equal(isPasswordPage("https://a.com/", "<p>olá</p>"), false);
  });
});

describe("pesquisa", () => {
  it("separa nomes de links", () => {
    assert.deepEqual(parseSearchInput(" https://www.Loja.de/pages/x?y=1 "), { kind: "link", host: "loja.de", label: "loja.de" });
    assert.equal(parseSearchInput("loja.co.uk")?.kind, "link");
    assert.deepEqual(parseSearchInput('"Nordlicht Commerce LLC"'), { kind: "name", label: NAME });
    assert.equal(parseSearchInput("Lumen B.V.")?.kind, "name");
    assert.equal(parseSearchInput("ab"), null);
  });

  it("faz 4 pesquisas com o nome entre aspas", () => {
    const q = buildQueries(NAME);
    assert.equal(q.length, 4);
    assert.ok(q.every((x) => x.startsWith(`"${NAME}"`)));
  });

  it("exclui redes sociais, marketplaces, registos, Estado e apps", () => {
    for (const h of [
      "facebook.com", "amazon.co.uk", "amazon.de", "opencorporates.com", "find-and-update.company-information.service.gov.uk",
      "sec.gov", "economie.gouv.fr", "apps.apple.com", "play.google.com", "x.com",
    ]) assert.equal(isExcludedHost(h), true, h);
    for (const h of ["loja.de", "ottokar-mode.de", "amazonia-shop.com", "abc.myshopify.com", "officeshop.de", "maxx.com"]) {
      assert.equal(isExcludedHost(h), false, h);
    }
  });

  it("junta resultados por site e fica com o máximo de 24", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ link: `https://loja${i}.de/`, position: i + 1 }));
    assert.equal(mergeHits(NAME, [many]).length, 24);
    const [first] = mergeHits(NAME, [
      many,
      [{ link: "https://alvo.de/policies/privacy-policy", snippet: "operated by Nordlicht Commerce LLC", position: 9 }],
    ]);
    assert.equal(first?.host, "alvo.de");
    assert.equal(first?.evidence, "full");
  });

  it("segue domínios escritos ao lado do nome", () => {
    const far = "x".repeat(400);
    assert.deepEqual(
      findLeads(`Lista: claragraz.at, sofia-x.com (Nordlicht Commerce LLC) info@mail.de facebook.com ${far} longe.de`, NAME, "forum.de"),
      ["claragraz.at", "sofia-x.com"],
    );
  });
});

describe("classificação", () => {
  const base: SiteFacts = {
    state: "open", isShopify: true, sells: true, onSite: "full", onOtherPages: "none",
    isDirectory: false, source: "google", evidence: "none",
  };
  const status = (p: Partial<SiteFacts>) => classifySite({ ...base, ...p }).status;

  it("segue a tabela", () => {
    assert.equal(status({}), "confirmed");
    assert.equal(status({ onSite: "partial" }), "probable");
    assert.equal(status({ onSite: "none" }), "discarded");
    assert.equal(status({ sells: false }), "discarded");
    assert.equal(status({ isDirectory: true }), "discarded");
    assert.equal(status({ state: "closed", onSite: "none", evidence: "partial" }), "probable");
    assert.equal(status({ state: "unreachable", onSite: "none", source: "list", evidence: "full" }), "probable");
    assert.equal(status({ state: "unreachable", onSite: "none" }), "discarded");
  });

  it("loja Shopify com password só confirma com o nome completo no Google", () => {
    const locked = { state: "locked", onSite: "none" } as const;
    assert.equal(status({ ...locked, evidence: "full" }), "confirmed");
    assert.equal(status({ ...locked, evidence: "partial" }), "probable");
    assert.equal(status({ ...locked, evidence: "full", source: "list" }), "probable");
    assert.equal(status({ ...locked, evidence: "full", isShopify: false }), "probable");
  });
});

describe("mercado e sede", () => {
  it("domínio → língua → moeda → país da loja", () => {
    const m = (o: Parameters<typeof resolveMarket>[0]) => resolveMarket(o)?.country;
    assert.equal(m({ host: "a.nl", lang: "de", currency: "GBP" }), "NL");
    assert.equal(m({ host: "a.co.uk" }), "GB");
    assert.equal(m({ host: "a.com", lang: "de", currency: "GBP" }), "DE");
    assert.equal(m({ host: "a.com", lang: "de-AT" }), "AT");
    assert.equal(m({ host: "a.com", lang: "en-US", currency: "AUD" }), "AU");
    assert.equal(m({ host: "a.com", lang: "en", currency: "EUR", shopCountry: "IE" }), "IE");
    assert.equal(m({ host: "a.io", lang: "en" }), undefined);
    // A moeda e a cidade desempatam entre países com a mesma língua
    assert.equal(m({ host: "a.com", lang: "es", currency: "MXN" }), "MX");
    assert.equal(m({ host: "a.com", lang: "fr", currency: "CAD" }), "CA");
    assert.equal(m({ host: "a.com", lang: "de", currency: "CHF" }), "CH");
    assert.equal(m({ host: "emmasalzburg.com", lang: "de", currency: "EUR" }), "AT");
    assert.equal(m({ host: "maria-wien.com", lang: "de", currency: "EUR" }), "AT");
    assert.equal(m({ host: "mariebruxelles.com", lang: "nl", currency: "EUR" }), "BE");
    assert.equal(m({ host: "marisalzburgo.com", lang: "es", currency: "EUR" }), "ES");
    // A morada do vendedor não é o mercado
    assert.equal(m({ host: "gracedublin.com", lang: "en", currency: "EUR", shopCountry: "PT" }), "IE");
    assert.equal(m({ host: "a.com", lang: "en", currency: "EUR", shopCountry: "PT" }), undefined);
  });

  it("põe todas as lojas dentro do seu país", () => {
    const world = JSON.parse(readFileSync("node_modules/world-atlas/countries-110m.json", "utf8"));
    const shapes = (feature(world, world.objects.countries) as unknown as { features: CountryShape[] }).features;
    const many = (country: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${country}${i}`, country }));
    const ids = { GB: "826", IT: "380", SE: "752", NZ: "554", IL: "376", US: "840", PT: "620", DE: "276" };
    const at = storePositions(Object.keys(ids).flatMap((c) => many(c, 180)), shapes);
    for (const [c, id] of Object.entries(ids)) {
      const shape = shapes.find((s) => s.id === id);
      const points = many(c, 180).map((s) => at.get(s.id)!);
      // Na esfera as fronteiras são curvas: um ou outro ponto mesmo à beira pode ficar do lado de lá
      const inside = points.filter((p) => geoContains(shape as never, [p.lng, p.lat])).length;
      assert.ok(inside >= 176, `${c}: ${inside}`);
      assert.equal(new Set(points.map((p) => `${p.lat},${p.lng}`)).size, 180, c);
    }
    assert.equal(storePositions(many("HK", 2), shapes).size, 2);
  });

  it("lê a morada junto ao nome", () => {
    assert.deepEqual(
      findAddressNearName("Eloise New York is a trade name of Nordlicht Commerce LLC\n5830 E 2nd St, Casper, Wyoming 82609", NAME),
      { country: "US", region: "Wyoming" },
    );
    assert.deepEqual(findAddressNearName("Nordlicht Commerce LLC, 30 N Gould St, Sheridan, WY 82801", NAME), { country: "US", region: "Wyoming" });
    assert.equal(findAddressNearName("Nordlicht Commerce LLC vende em España e Portugal", NAME), null);
    assert.equal(findAddressNearName("Nordlicht Commerce LLC, Kowloon, Hong Kong", NAME)?.country, "HK");
  });

  it("sem morada deduz pela forma jurídica", () => {
    assert.equal(resolveHeadquarters(NAME, [])?.country, "US");
    assert.equal(resolveHeadquarters("Lumen GmbH", [])?.country, "DE");
    assert.equal(resolveHeadquarters("Nordlicht Commerce", []), null);
  });
});

describe("ligações seguras", () => {
  it("recusa endereços privados", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "::1", "::ffff:10.0.0.1", "fd00::1"]) {
      assert.equal(isPublicAddress(ip), false, ip);
    }
    assert.equal(isPublicAddress("23.227.38.65"), true);
    assert.equal(isPublicAddress("2606:4700::1111"), true);
  });
});

describe("limites de pedidos", () => {
  it("reconhece recusas por excesso de pedidos, não erros normais", () => {
    assert.equal(isRateLimited(429, {}), true);
    assert.equal(isRateLimited(430, {}), true);
    assert.equal(isRateLimited(503, { "retry-after": "5" }), true);
    assert.equal(isRateLimited(403, {}, "<title>Just a moment...</title>"), true);
    assert.equal(isRateLimited(403, {}), false);
    assert.equal(isRateLimited(404, {}), false);
  });

  it("lê Retry-After em segundos e em data", () => {
    const now = Date.parse("2026-12-26T10:00:00Z");
    assert.equal(retryAfterMs("3", now), 3000);
    assert.equal(retryAfterMs("Sat, 26 Dec 2026 10:00:10 GMT", now), 10_000);
    assert.equal(retryAfterMs(undefined, now), null);
  });

  it("espaça os pedidos, abranda e recupera", async () => {
    const pace = new Pace(20, 100);
    const start = Date.now();
    await Promise.all([pace.wait(), pace.wait(), pace.wait(), pace.wait()]);
    assert.ok(Date.now() - start >= 55);
    for (let i = 0; i < 5; i++) pace.slower();
    assert.equal(pace.gapMs, 100);
    for (let i = 0; i < 200; i++) pace.faster();
    assert.equal(pace.gapMs, 20);
  });

  it("pára tudo quando vários sites diferentes recusam", () => {
    const b = new Breaker(3, 1000, 5000);
    b.refuse("a.com", 0);
    b.refuse("a.com", 10);
    b.refuse("b.com", 20);
    assert.equal(b.remaining(20), 0);
    b.refuse("c.com", 30);
    assert.equal(b.remaining(30), 5000);
    assert.equal(b.remaining(5030), 0);
  });

  it("um site que limitou a leitura não é dado como 'nome não aparece'", () => {
    const base = {
      state: "open", isShopify: true, sells: true, onSite: "none", onOtherPages: "none",
      isDirectory: false, evidence: "none", incomplete: true,
    } as const;
    assert.equal(classifySite({ ...base, source: "known" }).status, "probable");
    assert.equal(classifySite({ ...base, source: "google", onSite: "full" }).status, "confirmed");
  });
});

describe("filtros do mapa", () => {
  const store = (id: string, x: Partial<MapStore>): MapStore => ({
    id, host: `${id}.com`, companyIds: [], brandName: null, niche: null, campaigns: null, notes: null, advertisers: [],
    country: null, status: "confirmed", reason: null, foundOn: null, state: "open", activeAdCount: 0,
    adsKnown: false, creativeCount: 0, landingUrls: [], lastCheckedAt: null, ...x,
  });

  it("agrupa os nichos escritos à mão", () => {
    assert.deepEqual(nicheCategories("Moda / Calçado (Mulher)"), ["Moda", "Calçado"]);
    assert.deepEqual(nicheCategories("Moda & Casacos (Mulher)"), ["Moda"]);
    assert.deepEqual(nicheCategories("Casa (Cestos de Roupa)"), ["Casa"]);
    assert.deepEqual(nicheCategories("Joalharia Cobre (Mulher & Homem)"), ["Joalharia"]);
    assert.deepEqual(nicheCategories("Por confirmar"), []);
    assert.deepEqual(nicheAudiences("Moda (Homem & Mulher)"), ["Mulher", "Homem"]);
  });

  it("combina filtros e conta as opções com os outros filtros aplicados", () => {
    const all = [
      store("a", { country: "DE", niche: "Moda (Mulher)", activeAdCount: 60, adsKnown: true, companyIds: ["c"] }),
      store("b", { country: "DE", niche: "Joalharia (Mulher)", activeAdCount: 5, adsKnown: true }),
      store("c", { country: "ES", niche: "Moda (Homem)", adsKnown: true }),
      store("d", { country: "ES" }),
    ];
    const hq = new Map([["c", "US"]]);
    const ids = (f: object) => applyFilters(all, { ...NO_FILTERS, ...f }, hq).stores.map((s) => s.id).join("");
    assert.equal(ids({}), "abcd");
    assert.equal(ids({ market: ["DE"], niche: ["Moda"] }), "a");
    assert.equal(ids({ market: ["DE", "ES"], niche: ["Moda"] }), "ac");
    assert.equal(ids({ niche: ["Moda", "Joalharia"] }), "abc");
    assert.equal(ids({ ads: ["1"] }), "ab");
    assert.equal(ids({ ads: ["50"] }), "a");
    assert.equal(ids({ ads: ["0"] }), "c");
    assert.equal(ids({ ads: ["?"] }), "d");
    assert.equal(ids({ hq: ["US"] }), "a");
    const { counts } = applyFilters(all, { ...NO_FILTERS, market: ["DE"] }, hq);
    assert.equal(counts.market.get("ES"), 2);
    assert.equal(counts.niche.get("Moda"), 1);
  });

  it("filtra por campanha e separa «nenhuma» de «não se sabe»", () => {
    const all = [
      store("a", { campaigns: ["Natal", "Saldos"] }),
      store("b", { campaigns: ["Saldos"] }),
      store("c", { campaigns: [] }),
      store("d", {}),
    ];
    const ids = (v: string[]) => applyFilters(all, { ...NO_FILTERS, campaign: v }, new Map()).stores.map((s) => s.id).join("");
    assert.equal(ids(["Saldos"]), "ab");
    assert.equal(ids(["Natal"]), "a");
    assert.equal(ids([NO_CAMPAIGN]), "c");
    assert.equal(ids([UNKNOWN]), "d");
  });

  it("encontra a empresa pelo nome ou pelo dono, sem acentos", () => {
    const c = { name: "BettencourtRosa LLC", ownerName: "João Rosa" };
    assert.ok(companyMatches(c, "joao"));
    assert.ok(companyMatches(c, " bettencourt "));
    assert.ok(!companyMatches(c, "peka"));
    assert.ok(!companyMatches({ name: "RR Commerce LLC", ownerName: null }, "null"));
  });

  it("põe e tira opções; nos anúncios só fica um escalão", () => {
    const two = toggleFilter(toggleFilter(NO_FILTERS, "market", "DE"), "market", "AT");
    assert.deepEqual(two.market, ["DE", "AT"]);
    assert.deepEqual(toggleFilter(two, "market", "DE").market, ["AT"]);
    assert.deepEqual(toggleFilter(toggleFilter(NO_FILTERS, "ads", "1"), "ads", "50").ads, ["50"]);
    assert.deepEqual(NO_FILTERS.market, []);
  });
});

describe("nomes que não são empresas (casos reais da importação)", () => {
  const names = (text: string) => extractLegalNames(text).map((n) => n.name);

  it("ignora moradas, frases em maiúsculas, garantias e fornecedores", () => {
    for (const text of [
      "Business address: 3663 Las Vegas Boulevard South, Las Vegas, NV 89109, United States",
      "Business Address: 25 Grenfell Street, Adelaide SA 5000, Australia",
      "Michelle S.\nAdelaide (SA)\nFree Shipping with Australia Post",
      "2011\nUNE DÉCENNIE QUI LAISSE SA MARQUE\nÀ l’occasion",
      "PO 20 ROKOCH SA LÚČIME!",
      "COSTI DI SOSTITUZIONE O QUALSIASI DANNO ANALOGO, SIA ESSO FONDATO SU CONTRATTO",
      "Every sofa comes with a 5-Year Limited Structural Warranty, covering defects",
      "Limited Sale\nWomen Limited\nRings",
      "hCaptcha (Intuition Machines, Inc.) – ochrona",
      "Office 03, A Wing, Grace Plaza Shopping Premises Co-op Society Ltd, Swami Vivekananda Road",
    ]) assert.deepEqual(names(text), [], text);
  });

  it("continua a ler empresas com as mesmas siglas", () => {
    assert.deepEqual(names("Lumen Horloges SA, 1201 Genève"), ["Lumen Horloges SA"]);
    assert.deepEqual(names("Uitgever: Lumen Trading NV\nBrussel"), ["Lumen Trading NV"]);
    assert.deepEqual(names("Baltic Lumen SIA, Rīga"), ["Baltic Lumen SIA"]);
    assert.deepEqual(names("Operat de Polaris Enterprises Group LLC"), ["Polaris Enterprises Group LLC"]);
  });
});

describe("empresa da loja", () => {
  const base = { hasCompany: true, mine: false, wasConfirmed: false, byHand: false };
  it("sem confirmação à mão, segue o que o site mostra", () => {
    assert.ok(!keepsCompany({ ...base, hasCompany: false, status: "probable" }));
    assert.ok(keepsCompany({ ...base, status: "no_owner" }));
    assert.ok(keepsCompany({ ...base, status: "probable" }));
    assert.ok(!keepsCompany({ ...base, status: "confirmed" }));
    assert.ok(keepsCompany({ ...base, wasConfirmed: true, status: "confirmed" }));
    assert.ok(!keepsCompany({ ...base, mine: true, wasConfirmed: true, status: "probable" }));
  });
  it("confirmada à mão nunca muda nem desce", () => {
    for (const mine of [true, false]) {
      for (const status of ["probable", "no_owner", "discarded"] as const) assert.ok(keepsCompany({ ...base, byHand: true, mine, status }));
    }
    assert.ok(keepsCompany({ ...base, byHand: true, status: "confirmed" }));
    assert.ok(!keepsCompany({ ...base, byHand: true, mine: true, status: "confirmed" }));
  });
});

describe("link público", () => {
  it("faz um endereço legível e só aceita links com código", () => {
    assert.equal(shareName(" Loja do João & Cª "), "loja-do-joao-c");
    assert.equal(shareName("///"), "competitors");
    assert.equal(shareName("a".repeat(39) + " bc"), "a".repeat(39));
    assert.ok(isShareSlug("loja-do-joao-AbC_1234-xyz9876"));
    assert.ok(!isShareSlug("loja-do-joao"));
    assert.ok(!isShareSlug("a/../b-AbC_1234-xyz9876"));
  });

  it("nunca deixa sair notas; donos e anunciantes só se pedido", () => {
    const data = {
      companies: [
        { id: "c", name: "X LLC", ownerName: "Dono", hqCountry: "US", hqRegion: null, hqSource: null, lastSearchedAt: "a", nextSyncAt: "b" },
      ],
      stores: [
        { id: "s", host: "x.com", companyIds: ["c"], notes: "interno", reason: "motivo", advertisers: ["Pessoa"] } as unknown as MapStore,
      ],
    };
    const closed = JSON.stringify(publicMapData(data, false));
    for (const secret of ["Dono", "interno", "motivo", "Pessoa"]) assert.ok(!closed.includes(secret), secret);
    const open = publicMapData(data, true);
    assert.equal(open.companies[0]!.ownerName, "Dono");
    assert.deepEqual(open.stores[0]!.advertisers, ["Pessoa"]);
    assert.equal(open.stores[0]!.notes, null);
  });
});
