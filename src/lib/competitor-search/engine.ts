import "server-only";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db";
import { assertTransparencyAllowed, isTransparencyEnabledByEnv } from "@/lib/competitor-ads/transparency-gate";
import {
  companyKey,
  isGenericCompanyName,
  isIgnoredCompany,
  rankOwners,
  splitLegalForm,
} from "@/lib/competitor-search/legal-names";
import { refreshCompanyAggregates, refreshDomainAds } from "@/lib/competitor-search/map-data";
import { resolveHeadquarters, type Address } from "@/lib/competitor-search/places";
import {
  buildQueries,
  keepsCompany,
  MAX_SITES,
  mergeHits,
  normalizeHostname,
  parseSearchInput,
  SITES_IN_PARALLEL,
  SYNC_EVERY_DAYS,
  type Candidate,
  type MatchStatus,
} from "@/lib/competitor-search/rules";
import { hasSerperKey, SerperBusyError, serperSearch, SerperUnavailableError } from "@/lib/competitor-search/serper";
import { crawlPauseMs } from "@/lib/competitor-search/safe-fetch";
import { crawlSite, judgeSite, nameIsClear, ownerIsClear, type SiteVerdict } from "@/lib/competitor-search/site-crawl";
import { CompetitorCompany, type CompetitorCompanyDoc } from "@/models/CompetitorCompany";
import { CompetitorDomain } from "@/models/CompetitorDomain";
import { CompetitorLink } from "@/models/CompetitorLink";
import { CompetitorSearch, type CompetitorSearchDoc } from "@/models/CompetitorSearch";
import { Store } from "@/models/Store";

type Id = mongoose.Types.ObjectId;

type StoredCandidate = Candidate & {
  /** null = ainda por abrir. */
  status: MatchStatus | null;
  reason: string | null;
  addresses: Address[];
  /** Ronda (= adiamentos já feitos) em que o site limitou os pedidos. */
  limitedRound?: number | null;
};
type SearchJob = Omit<CompetitorSearchDoc, "candidates"> & { candidates: StoredCandidate[] };

const DAY_MS = 86_400_000;
const SYNC_MS = SYNC_EVERY_DAYS * DAY_MS;
/** Margem para o último lote de sites acabar depois do orçamento de tempo. */
const LOCK_MARGIN_MS = 120_000;
const MAX_ERRORS = 3;
const MAX_STEPS = 60;
/** Sites que limitam pedidos: tentar mais 5 vezes, com cada vez mais intervalo (~5 h). */
const MAX_DEFERRALS = 5;
const DEFER_MS = 20 * 60_000;
const PRIORITY = { manual: 0, import: 1, weekly: 2 } as const;
const ACTIVE = ["queued", "running"] as const;

const toId = (id: Id | string): Id =>
  typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

// ───────────────────────────── Empresas ─────────────────────────────

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function upsertCompany(ws: Id, name: string): Promise<CompetitorCompanyDoc> {
  const legalNameKey = companyKey(name);
  const filter = { workspaceId: ws, legalNameKey, deletedAt: null };
  try {
    const doc = await CompetitorCompany.findOneAndUpdate(
      filter,
      { $setOnInsert: { ...filter, legalName: name.trim() } },
      { upsert: true, returnDocument: "after" },
    ).lean<CompetitorCompanyDoc>();
    return doc!;
  } catch (e) {
    // Duas pesquisas a criar a mesma empresa ao mesmo tempo
    const again = await CompetitorCompany.findOne(filter).lean<CompetitorCompanyDoc>();
    if (again) return again;
    throw e;
  }
}

/** Reserva a empresa por uma semana. false = outra pesquisa já tratou dela. */
async function claimCompanyWeek(companyId: Id): Promise<boolean> {
  const now = new Date();
  const res = await CompetitorCompany.updateOne(
    { _id: companyId, $or: [{ nextSyncAt: null }, { nextSyncAt: { $lte: now } }] },
    { $set: { nextSyncAt: new Date(now.getTime() + SYNC_MS) } },
  );
  return res.modifiedCount === 1;
}

// ─────────────────────────────── Fila ───────────────────────────────

export type EnqueueResult = {
  queued: number;
  invalid: number;
  alreadyQueued: number;
  /** Nomes de empresas que só o Google resolve, sem chave configurada. */
  needsKey: number;
};

/** Uma linha por nome ou link. */
export async function enqueueSearches(
  workspaceId: Id | string,
  lines: string[],
): Promise<EnqueueResult> {
  await connectToDatabase();
  const ws = toId(workspaceId);
  const parsed = new Map<string, NonNullable<ReturnType<typeof parseSearchInput>>>();
  let invalid = 0;
  let needsKey = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const p = parseSearchInput(line);
    if (!p || (p.kind === "name" && isGenericCompanyName(p.label))) {
      invalid++;
      continue;
    }
    if (p.kind === "name" && !hasSerperKey()) {
      needsKey++;
      continue;
    }
    parsed.set(p.kind === "link" ? p.host : companyKey(p.label), p);
  }
  if (parsed.size === 0) return { queued: 0, invalid, alreadyQueued: 0, needsKey };

  const active = await CompetitorSearch.find({ workspaceId: ws, status: { $in: ACTIVE } })
    .select("kind host label")
    .lean();
  const activeKeys = new Set(active.map((a) => a.host ?? companyKey(a.label)));
  const trigger = parsed.size === 1 ? ("manual" as const) : ("import" as const);

  const docs = [...parsed]
    .filter(([key]) => !activeKeys.has(key))
    .map(([, p]) => ({
      workspaceId: ws,
      kind: p.kind === "link" ? ("link" as const) : ("company" as const),
      label: p.label,
      host: p.kind === "link" ? p.host : null,
      trigger,
      priority: PRIORITY[trigger],
      phase: p.kind === "link" ? ("owner" as const) : ("google" as const),
    }));
  if (docs.length) await CompetitorSearch.insertMany(docs);
  return { queued: docs.length, invalid, alreadyQueued: parsed.size - docs.length, needsKey };
}

export type StoreImport = {
  host: string;
  advertisers: string[];
  activeAdCount: number | null;
  niche: string | null;
  notes: string | null;
};

/** Lista de lojas com o que já se sabe delas (nicho, anunciante no Google Ads…). */
export async function enqueueStoreImport(workspaceId: Id | string, stores: StoreImport[]): Promise<number> {
  await connectToDatabase();
  const ws = toId(workspaceId);
  const active = await CompetitorSearch.find({ workspaceId: ws, status: { $in: ACTIVE }, kind: "link" })
    .select("host")
    .lean();
  const busy = new Set(active.map((a) => a.host));
  const fresh = [...new Map(stores.map((s) => [normalizeHostname(s.host), s])).entries()].filter(
    ([host]) => !busy.has(host),
  );
  await CompetitorSearch.insertMany(
    fresh.map(([host, { advertisers, activeAdCount, niche, notes }]) => ({
      workspaceId: ws,
      kind: "link" as const,
      label: host,
      host,
      trigger: "import" as const,
      priority: PRIORITY.import,
      phase: "owner" as const,
      hint: { advertisers, activeAdCount, niche, notes },
    })),
  );
  return fresh.length;
}

async function enqueueCompany(
  company: Pick<CompetitorCompanyDoc, "_id" | "workspaceId" | "legalName">,
  trigger: "manual" | "weekly",
): Promise<boolean> {
  const busy = await CompetitorSearch.exists({
    workspaceId: company.workspaceId,
    companyId: company._id,
    status: { $in: ACTIVE },
  });
  if (busy) return false;
  await CompetitorSearch.create({
    workspaceId: company.workspaceId,
    kind: "company",
    label: company.legalName,
    companyId: company._id,
    trigger,
    priority: PRIORITY[trigger],
    phase: "google",
  });
  return true;
}

/** Pesquisar já uma empresa, mesmo que tenha sido vista esta semana. */
export async function enqueueCompanyNow(workspaceId: Id | string, companyId: string) {
  await connectToDatabase();
  const company = await CompetitorCompany.findOne({
    _id: companyId,
    workspaceId: toId(workspaceId),
    deletedAt: null,
  }).lean<CompetitorCompanyDoc>();
  if (!company) return false;
  await CompetitorCompany.updateOne(
    { _id: company._id },
    { $set: { nextSyncAt: new Date(Date.now() + SYNC_MS) } },
  );
  return enqueueCompany(company, "manual");
}

/** Lojas indicadas à mão para uma empresa: só abre os sites, sem gastar créditos. */
export async function enqueueStoresForCompany(
  workspaceId: Id | string,
  companyId: string,
  hosts: string[],
): Promise<boolean> {
  await connectToDatabase();
  const company = await CompetitorCompany.findOne({
    _id: companyId,
    workspaceId: toId(workspaceId),
    deletedAt: null,
  }).lean<CompetitorCompanyDoc>();
  if (!company) return false;
  await CompetitorSearch.create({
    workspaceId: company.workspaceId,
    kind: "company",
    label: company.legalName,
    companyId: company._id,
    trigger: "manual",
    priority: PRIORITY.manual,
    phase: "verify",
    candidates: hosts
      .slice(0, MAX_SITES)
      .map((host) => toStored({ host, source: "manual", urls: [], evidence: "none" })),
  });
  return true;
}

/**
 * Põe na fila tudo o que não é visto há 7 dias: empresas (pesquisa completa) e
 * lojas ainda sem dono (só reabre a loja, sem gastar créditos).
 */
export async function enqueueWeeklySync(
  opts: { workspaceId?: Id | string; force?: boolean; limit?: number } = {},
): Promise<number> {
  await connectToDatabase();
  const scope = opts.workspaceId ? { workspaceId: toId(opts.workspaceId) } : {};
  const now = new Date();
  const limit = opts.limit ?? 500;
  if (opts.force) {
    await CompetitorCompany.updateMany(
      { ...scope, deletedAt: null },
      { $set: { nextSyncAt: null } },
    );
  }

  let queued = 0;
  const due = await CompetitorCompany.find({
    ...scope,
    deletedAt: null,
    $or: [{ nextSyncAt: null }, { nextSyncAt: { $lte: now } }],
  })
    .select("_id workspaceId legalName")
    .sort({ lastSearchedAt: 1 })
    .limit(limit)
    .lean<CompetitorCompanyDoc[]>();
  for (const company of due) {
    // Reservar primeiro evita que dois crons ponham a mesma empresa na fila
    if (!(await claimCompanyWeek(company._id))) continue;
    if (isGenericCompanyName(company.legalName)) continue;
    if (await enqueueCompany(company, "weekly")) queued++;
  }

  const stale = new Date(now.getTime() - SYNC_MS);
  const ownerless = await CompetitorDomain.find({
    ...scope,
    deletedAt: null,
    matchStatus: "no_owner",
    lastScannedAt: { $lte: stale },
  })
    .select("_id workspaceId host")
    .limit(limit)
    .lean();
  for (const d of ownerless) {
    const claimed = await CompetitorDomain.updateOne(
      { _id: d._id, lastScannedAt: { $lte: stale } },
      { $set: { lastScannedAt: now } },
    );
    if (claimed.modifiedCount !== 1) continue;
    await CompetitorSearch.create({
      workspaceId: d.workspaceId,
      kind: "link",
      label: d.host,
      host: d.host,
      trigger: "weekly",
      priority: PRIORITY.weekly,
      phase: "owner",
    });
    queued++;
  }
  return queued;
}

async function claimNext(ws: Id | null, budgetMs: number): Promise<SearchJob | null> {
  const now = new Date();
  // Sem chave só ficam à espera os nomes de que ainda não se conhece nenhuma loja
  const runnable = hasSerperKey() ? [] : [{ $or: [{ phase: { $ne: "google" as const } }, { companyId: { $ne: null } }] }];
  return CompetitorSearch.findOneAndUpdate(
    {
      ...(ws ? { workspaceId: ws } : {}),
      status: { $in: ACTIVE },
      $and: [
        { $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
        { $or: [{ notBefore: null }, { notBefore: { $lte: now } }] },
        ...runnable,
      ],
    },
    [
      {
        $set: {
          status: "running",
          steps: { $add: [{ $ifNull: ["$steps", 0] }, 1] },
          startedAt: { $ifNull: ["$startedAt", now] },
          lockedUntil: new Date(now.getTime() + budgetMs + LOCK_MARGIN_MS),
        },
      },
    ],
    { sort: { priority: 1, createdAt: 1 }, returnDocument: "after", updatePipeline: true },
  ).lean<SearchJob>();
}

export type AdvanceResult = "idle" | "worked" | "unavailable";

/** Avança a próxima pesquisa da fila durante, no máximo, `budgetMs`. */
export async function advanceQueue(opts: {
  workspaceId?: Id | string;
  budgetMs: number;
}): Promise<AdvanceResult> {
  // Bloqueio geral: não vale a pena gastar tentativas
  if (crawlPauseMs() > 0) return "idle";
  await connectToDatabase();
  const job = await claimNext(opts.workspaceId ? toId(opts.workspaceId) : null, opts.budgetMs);
  if (!job) return "idle";

  try {
    if (job.steps > MAX_STEPS) throw new Error("A pesquisa não terminou ao fim de demasiados passos.");
    await runSearch(job, Date.now() + opts.budgetMs);
    return "worked";
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro inesperado.";
    const unavailable = e instanceof SerperUnavailableError;
    const busy = e instanceof SerperBusyError;
    const errorCount = (job.errorCount ?? 0) + (unavailable || busy ? 0 : 1);
    const giveUp = errorCount >= MAX_ERRORS || job.steps > MAX_STEPS;
    await CompetitorSearch.updateOne(
      { _id: job._id },
      {
        $set: {
          status: giveUp ? "error" : "queued",
          message,
          errorCount,
          lockedUntil: null,
          // Sem créditos/chave: volta à fila e tenta mais tarde, sem perder a pesquisa
          notBefore: giveUp ? null : new Date(Date.now() + (unavailable ? 60 : busy ? 2 : 5) * 60_000),
          finishedAt: giveUp ? new Date() : null,
        },
      },
    );
    if (giveUp && job.companyId) {
      // Não ficar uma semana à espera por causa de uma falha
      await CompetitorCompany.updateOne(
        { _id: job.companyId },
        { $set: { nextSyncAt: new Date(Date.now() + DAY_MS) } },
      );
    }
    // "idle" faz quem chamou esperar antes de pegar noutra pesquisa
    return unavailable ? "unavailable" : busy ? "idle" : "worked";
  }
}

// ───────────────────────────── Pesquisa ─────────────────────────────

const save = (job: SearchJob, set: Partial<SearchJob>) => {
  Object.assign(job, set);
  return CompetitorSearch.updateOne({ _id: job._id }, { $set: set as Partial<CompetitorSearchDoc> });
};

/** Volta à fila para mais tarde. false = já se adiou vezes suficientes. */
async function defer(job: SearchJob, message: string): Promise<boolean> {
  const deferrals = job.deferrals ?? 0;
  // Numa pausa geral a culpa não é desta loja: não conta como tentativa
  const pause = crawlPauseMs();
  if (pause === 0 && deferrals >= MAX_DEFERRALS) return false;
  await save(job, {
    status: "queued",
    deferrals: pause > 0 ? deferrals : deferrals + 1,
    message,
    lockedUntil: null,
    notBefore: new Date(Date.now() + (pause || DEFER_MS * (deferrals + 1))),
    ...(pause > 0 ? { candidates: job.candidates.map((c) => ({ ...c, limitedRound: null })) } : {}),
  });
  return true;
}

const finish = (job: SearchJob, message: string) =>
  save(job, {
    status: "done",
    phase: "finish",
    message,
    lockedUntil: null,
    notBefore: null,
    finishedAt: new Date(),
  });

async function runSearch(job: SearchJob, deadline: number): Promise<void> {
  const own = await ownHosts(job.workspaceId);

  if (job.phase === "owner") {
    const done = await findOwner(job, own);
    if (done) return;
  }
  const company = await loadCompany(job);
  if (!company) {
    await finish(job, "A empresa foi removida.");
    return;
  }
  if (job.phase === "google") {
    if (await searchGoogle(job, company, own)) return;
  }
  if (job.phase === "verify") {
    if (!(await verifySites(job, company, own, deadline))) {
      if (job.status === "running") await save(job, { lockedUntil: null });
      return;
    }
    await finishCompany(job, company);
    await save(job, { phase: "ads" });
  }
  if (job.phase === "ads") {
    if (!(await refreshAds(company, deadline))) {
      await save(job, { lockedUntil: null });
      return;
    }
    await refreshCompanyAggregates(job.workspaceId, company._id);
    const n = (s: string) => job.candidates.filter((c) => c.status === s).length;
    const summary = [
      plural(n("confirmed"), "confirmada", "confirmadas"),
      plural(n("probable"), "provável", "prováveis"),
      plural(n("discarded"), "descartada", "descartadas"),
    ];
    await finish(job, summary.join(" · "));
  }
}

async function loadCompany(job: SearchJob): Promise<CompetitorCompanyDoc | null> {
  if (job.companyId) {
    return CompetitorCompany.findOne({ _id: job.companyId, deletedAt: null }).lean<CompetitorCompanyDoc>();
  }
  const company = await upsertCompany(job.workspaceId, job.label);
  await save(job, { companyId: company._id });
  return company;
}

/** As tuas próprias lojas nunca são concorrentes. */
async function ownHosts(ws: Id): Promise<Set<string>> {
  const stores = await Store.find({ workspaceId: ws }).select("shopDomain displayUrl").lean();
  return new Set(
    stores.flatMap((s) => [s.shopDomain, s.displayUrl]).filter(Boolean).map((h) => normalizeHostname(h!)),
  );
}

/** Passo 2 — descobrir a empresa a partir da loja. true = pesquisa terminada. */
async function findOwner(job: SearchJob, own: Set<string>): Promise<boolean> {
  const host = job.host!;
  if (own.has(host)) {
    await finish(job, "É uma das tuas lojas.");
    return true;
  }
  const crawl = await crawlSite(host, [], ownerIsClear);
  const advertisers = job.hint?.advertisers.length
    ? job.hint.advertisers
    : ((await CompetitorDomain.findOne({ workspaceId: job.workspaceId, host, deletedAt: null })
        .select("advertisers")
        .lean())?.advertisers ?? []);
  const owners = rankOwners(crawl.pages);
  const adKeys = new Set(advertisers.map(companyKey));
  // Vários nomes no site: ganha o que também paga os anúncios
  const onSite = owners.find((o) => adKeys.has(o.key)) ?? owners[0];
  const advertiser = advertisers.find((a) => splitLegalForm(a).form && !isGenericCompanyName(a) && !isIgnoredCompany(a));
  // Só vale o anunciante depois de o site ter sido lido até ao fim
  const owner = onSite ?? (!crawl.incomplete && advertiser ? { name: advertiser } : undefined);
  const source = onSite || !owner ? ("link" as const) : ("ads" as const);

  if (!owner) {
    if (crawl.incomplete && (await defer(job, "A loja limitou os pedidos; tenta-se mais tarde."))) return true;
    const why = crawl.incomplete
      ? "A loja limitou os pedidos; volta a ser vista na próxima semana."
      : crawl.state === "open"
        ? "Não encontrei o nome da empresa nas páginas da loja."
        : crawl.state === "locked"
          ? "A loja está fechada com password."
          : crawl.state === "closed"
            ? "A loja está fechada."
            : "O site não abre.";
    // Se já sabíamos o dono (sync anterior), não o apagar por a loja estar em baixo
    const candidate: Candidate = { host, source: "link", urls: [], evidence: "none" };
    const verdict = { ...judgeSite(crawl, "", candidate), reason: why };
    await saveDomain(job.workspaceId, null, verdict, "link", "no_owner");
    await saveHint(job, verdict.host);
    await finish(job, why);
    return true;
  }

  const company = await upsertCompany(job.workspaceId, owner.name);
  const verdict = judgeSite(crawl, owner.name, { host, source, urls: [], evidence: "none" });
  await saveDomain(job.workspaceId, company._id, verdict, source);
  await saveHint(job, verdict.host);
  await save(job, {
    companyId: company._id,
    label: job.label,
    phase: "google",
    candidates: [toStored({ host: verdict.host, source, urls: [], evidence: "none" }, verdict)],
  });

  // Várias lojas da mesma empresa na lista: a pesquisa (4 créditos) só se faz uma vez
  // Sem chave fica só o dono; as lojas conhecidas continuam a ser vistas todas as semanas
  const firstThisWeek = await claimCompanyWeek(company._id);
  if (!firstThisWeek || !hasSerperKey()) {
    await mergeHeadquarters(company, verdict.addresses);
    await refreshCompanyAggregates(job.workspaceId, company._id);
    await finish(job, `Dono: ${company.legalName}${firstThisWeek ? "" : " (já vista esta semana)"}`);
    return true;
  }
  return false;
}

/** Guarda na loja o que a lista importada dizia dela. */
async function saveHint(job: SearchJob, host: string): Promise<void> {
  if (!job.hint) return;
  const { advertisers, activeAdCount, niche, notes } = job.hint;
  await CompetitorDomain.updateOne(
    { workspaceId: job.workspaceId, host, deletedAt: null },
    {
      $set: {
        ...(advertisers.length ? { advertisers } : {}),
        ...(activeAdCount != null ? { activeAdCount, adsCheckedAt: new Date() } : {}),
        ...(niche ? { niche } : {}),
        ...(notes ? { notes } : {}),
      },
    },
  );
}

/** Passo 3 — 4 pesquisas no Google (sem chave, só as lojas já conhecidas). true = pesquisa terminada. */
async function searchGoogle(
  job: SearchJob,
  company: CompetitorCompanyDoc,
  own: Set<string>,
): Promise<boolean> {
  const lastSearch = company.lastSearchedAt?.getTime() ?? 0;
  if (job.kind === "company" && job.trigger === "import" && Date.now() - lastSearch < SYNC_MS) {
    await finish(job, "Já pesquisada esta semana.");
    return true;
  }
  const canSearch = hasSerperKey();
  const queries = canSearch ? buildQueries(company.legalName) : [];
  const results = await Promise.allSettled(queries.map(serperSearch));
  const ok = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const failed = results.find((r) => r.status === "rejected");
  const credits = (job.credits ?? 0) + ok.reduce((s, r) => s + r.credits, 0);
  await save(job, { credits });
  const stop = failed?.reason instanceof SerperUnavailableError || failed?.reason instanceof SerperBusyError;
  if (failed && (ok.length === 0 || stop)) throw failed.reason;

  const skip = new Set([...own, ...job.candidates.map((c) => c.host)]);
  const fresh = mergeHits(company.legalName, ok.map((r) => r.hits)).filter((c) => !skip.has(c.host));
  fresh.forEach((c) => skip.add(c.host));

  // Lojas já conhecidas desta empresa: voltar a confirmar, as mais antigas primeiro
  const known = await CompetitorDomain.find({
    workspaceId: job.workspaceId,
    companyId: company._id,
    deletedAt: null,
    matchStatus: { $ne: "discarded" },
  })
    .select("host discoverySource foundOn advertisers")
    .sort({ lastScannedAt: 1 })
    .lean();
  // Uma loja já conhecida que hoje não abre não pode ser descartada só porque
  // o Google a devolveu sem mostrar o nome
  const knownHosts = new Set(known.map((d) => d.host));
  for (const c of fresh) if (c.evidence === "none" && knownHosts.has(c.host)) c.source = "known";
  const rechecks: Candidate[] = known
    .filter((d) => !skip.has(d.host))
    .map((d) => ({
      host: d.host,
      source: d.advertisers?.some((a) => companyKey(a) === company.legalNameKey)
        ? "ads"
        : d.discoverySource === "manual" || d.discoverySource === "seed"
          ? "manual"
          : "known",
      urls: d.foundOn ? [d.foundOn] : [],
      evidence: "none",
    }));

  await save(job, {
    phase: "verify",
    candidates: [...job.candidates, ...[...fresh, ...rechecks].map((c) => toStored(c))].slice(0, MAX_SITES),
  });
  await CompetitorCompany.updateOne(
    { _id: company._id },
    {
      $set: {
        nextSyncAt: new Date(Date.now() + SYNC_MS),
        ...(canSearch ? { lastSearchedAt: new Date() } : {}),
      },
    },
  );
  return false;
}

function toStored(c: Candidate, verdict?: SiteVerdict): StoredCandidate {
  return {
    ...c,
    status: verdict?.status ?? null,
    reason: verdict?.reason ?? null,
    addresses: verdict?.addresses ?? [],
  };
}

/** Passos 4 a 6 — abrir sites 3 a 3 e seguir pistas. true = não falta nenhum. */
async function verifySites(
  job: SearchJob,
  company: CompetitorCompanyDoc,
  own: Set<string>,
  deadline: number,
): Promise<boolean> {
  const list = job.candidates;
  const seen = new Set([...own, ...list.map((c) => c.host)]);
  const round = job.deferrals ?? 0;
  const canDefer = round < MAX_DEFERRALS;

  for (;;) {
    const pending = list.filter((c) => c.status == null);
    const batch = pending.filter((c) => c.limitedRound !== round).slice(0, SITES_IN_PARALLEL);
    if (batch.length === 0) {
      if (pending.length === 0) return true;
      const sites = plural(pending.length, "site limitou", "sites limitaram");
      return !(await defer(job, `${sites} os pedidos; tenta-se mais tarde.`));
    }
    if (Date.now() >= deadline) return false;

    await Promise.all(
      batch.map(async (c) => {
        const crawl = await crawlSite(c.host, c.urls, nameIsClear(company.legalName));
        // Redirecionou para um site que já está na lista: conta uma vez só
        if (crawl.host !== c.host && seen.has(crawl.host)) {
          c.status = "discarded";
          c.reason = `Redireciona para ${crawl.host}`;
          await CompetitorDomain.updateOne(
            { workspaceId: job.workspaceId, host: c.host, companyId: company._id, deletedAt: null },
            { $set: { matchStatus: "discarded", matchReason: c.reason, isActive: false } },
          );
          return;
        }
        seen.add(crawl.host);
        const verdict = judgeSite(crawl, company.legalName, c);
        if (crawl.incomplete && verdict.status !== "confirmed") {
          if (canDefer) {
            c.limitedRound = round;
            return;
          }
          if (await keepPrevious(job.workspaceId, company._id, c)) return;
        }
        c.status = verdict.status;
        c.reason = verdict.reason;
        c.addresses = verdict.addresses;
        await saveDomain(job.workspaceId, company._id, verdict, c.source);

        for (const host of verdict.leads) {
          if (list.length >= MAX_SITES) break;
          if (seen.has(host)) continue;
          seen.add(host);
          list.push(toStored({ host, source: "list", urls: [], evidence: "full" }));
        }
      }),
    );
    await save(job, { candidates: list });
  }
}

/** Site que nunca deixou ler tudo: vale o que já se sabia dele. */
async function keepPrevious(ws: Id, companyId: Id, c: StoredCandidate): Promise<boolean> {
  const known = await CompetitorDomain.findOneAndUpdate(
    {
      workspaceId: ws,
      host: c.host,
      companyId,
      deletedAt: null,
      matchStatus: { $in: ["confirmed", "probable"] },
    },
    { $set: { lastScannedAt: new Date() } },
  )
    .select("matchStatus")
    .lean();
  if (!known) return false;
  c.status = known.matchStatus as MatchStatus;
  c.reason = "O site limitou os pedidos; mantém-se o resultado anterior";
  return true;
}

/** Grava a loja e a ligação à empresa. */
async function saveDomain(
  ws: Id,
  companyId: Id | null,
  v: SiteVerdict,
  source: Candidate["source"],
  forced?: "no_owner",
): Promise<void> {
  const now = new Date();
  const status = forced ?? v.status;
  const existing = await CompetitorDomain.findOne({ workspaceId: ws, host: v.host, deletedAt: null })
    .select("_id companyId matchStatus companyConfirmed countrySource")
    .lean();
  const mine = Boolean(existing?.companyId && companyId && String(existing.companyId) === String(companyId));
  const byHand = Boolean(existing?.companyId && existing.companyConfirmed);

  if (status === "discarded") {
    if (!existing) return;
    if (mine && byHand) {
      await CompetitorDomain.updateOne(
        { _id: existing._id },
        { $set: { storeState: v.state, isActive: v.state === "open", lastScannedAt: now } },
      );
      return;
    }
    if (companyId) await setLink(ws, companyId, existing._id, null, v);
    if (mine) {
      await CompetitorDomain.updateOne(
        { _id: existing._id },
        {
          $set: {
            matchStatus: "discarded",
            matchReason: v.reason,
            storeState: v.state,
            isActive: false,
            lastScannedAt: now,
          },
        },
      );
    }
    return;
  }

  // Loja sem dono visível agora, mas com dono já conhecido: só atualizar o estado
  const keepOwner = keepsCompany({
    status,
    hasCompany: Boolean(existing?.companyId),
    mine,
    wasConfirmed: existing?.matchStatus === "confirmed",
    byHand,
  });

  const facts = {
    storeState: v.state,
    lastSeenAt: now,
    lastScannedAt: now,
    ...(v.isShopify ? { isShopify: true } : {}),
    ...(v.state === "open"
      ? { brandName: v.brandName, language: v.lang, currency: v.currency, isActive: true }
      : { isActive: false }),
    ...(v.country && existing?.countrySource !== "list" ? { country: v.country, countrySource: v.countrySource } : {}),
  };
  const discoverySource = source === "known" ? "google" : source === "ads" ? "transparency" : source;
  const doc = await CompetitorDomain.findOneAndUpdate(
    { workspaceId: ws, host: v.host, deletedAt: null },
    {
      $setOnInsert: { workspaceId: ws, host: v.host, firstSeenAt: now, discoverySource },
      $set: {
        ...facts,
        ...(keepOwner
          ? {}
          : { companyId, matchStatus: status, matchReason: v.reason, foundOn: v.foundOn }),
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  )
    .select("_id")
    .lean();
  if (companyId && doc) {
    await setLink(ws, companyId, doc._id, mine && byHand ? "confirmed" : (status as "confirmed" | "probable"), v);
  }
}

async function setLink(
  ws: Id,
  companyId: Id,
  domainId: Id,
  status: "confirmed" | "probable" | null,
  v: SiteVerdict,
): Promise<void> {
  const pair = {
    workspaceId: ws,
    fromType: "company" as const,
    fromId: companyId,
    toType: "domain" as const,
    toId: domainId,
  };
  const kind = status === "confirmed" ? ("same_legal" as const) : ("suspected_cluster" as const);
  await CompetitorLink.deleteMany({
    ...pair,
    kind: { $in: ["same_legal", "suspected_cluster"], ...(status ? { $ne: kind } : {}) },
  });
  if (!status) return;
  await CompetitorLink.updateOne(
    { ...pair, kind },
    { $set: { score: status === "confirmed" ? 1 : 0.5, meta: { reason: v.reason, foundOn: v.foundOn } } },
    { upsert: true },
  );
}

/** Passo 7 — sede: morada junto ao nome; sem morada, a forma jurídica. */
async function mergeHeadquarters(
  company: CompetitorCompanyDoc,
  addresses: Address[],
): Promise<void> {
  const hq = resolveHeadquarters(company.legalName, addresses);
  if (!hq || (hq.source === "legal_form" && company.hqSource === "address")) return;
  await CompetitorCompany.updateOne(
    { _id: company._id },
    { $set: { hqCountry: hq.country, hqRegion: hq.region, hqSource: hq.source } },
  );
}

async function finishCompany(job: SearchJob, company: CompetitorCompanyDoc) {
  const addresses = job.candidates
    .filter((c) => c.status === "confirmed")
    .flatMap((c) => c.addresses);
  await mergeHeadquarters(company, addresses);
  await CompetitorCompany.updateOne({ _id: company._id }, { $set: { lastScannedAt: new Date() } });
  await refreshCompanyAggregates(job.workspaceId, company._id);
}

/** Anúncios no Google das lojas da empresa (se houver fornecedor configurado). */
async function refreshAds(company: CompetitorCompanyDoc, deadline: number): Promise<boolean> {
  if (!isTransparencyEnabledByEnv()) return true;
  const stale = new Date(Date.now() - (SYNC_EVERY_DAYS - 1) * DAY_MS);
  const domains = await CompetitorDomain.find({
    companyId: company._id,
    deletedAt: null,
    matchStatus: { $in: ["confirmed", "probable"] },
    $or: [{ adsCheckedAt: null }, { adsCheckedAt: { $lte: stale } }],
  })
    .select("_id host workspaceId")
    .lean();
  for (const d of domains) {
    if (Date.now() >= deadline) return false;
    if (!(await assertTransparencyAllowed()).ok) return true;
    await CompetitorDomain.updateOne({ _id: d._id }, { $set: { adsCheckedAt: new Date() } });
    try {
      await refreshDomainAds(d.workspaceId, { _id: d._id, host: d.host });
    } catch (e) {
      console.error("[competitor-search] ads", d.host, e);
    }
  }
  return true;
}

// ────────────────────────────── Estado ──────────────────────────────

export type SearchProgress = {
  id: string;
  label: string;
  companyId: string | null;
  companyName: string | null;
  status: "queued" | "running" | "done" | "error";
  phase: string;
  checked: number;
  total: number;
  confirmed: number;
  probable: number;
  message: string | null;
};

export type QueueStatus = {
  configured: boolean;
  queued: number;
  /** Das que esperam, quantas podem avançar já. */
  ready: number;
  running: SearchProgress[];
  recent: SearchProgress[];
  /** Última falha que mantém pesquisas em espera (ex. sem créditos). */
  waitingReason: string | null;
};

export async function getQueueStatus(workspaceId: Id | string): Promise<QueueStatus> {
  await connectToDatabase();
  const ws = toId(workspaceId);
  const fields = "label companyId status phase message candidates.status startedAt";
  const [active, later, running, recent, waiting] = await Promise.all([
    CompetitorSearch.countDocuments({ workspaceId: ws, status: { $in: ACTIVE } }),
    CompetitorSearch.countDocuments({ workspaceId: ws, status: "queued", notBefore: { $gt: new Date() } }),
    CompetitorSearch.find({ workspaceId: ws, status: "running" }).select(fields).sort({ startedAt: 1 }).limit(6).lean(),
    CompetitorSearch.find({ workspaceId: ws, status: { $in: ["done", "error"] } })
      .select(fields)
      .sort({ finishedAt: -1 })
      .limit(8)
      .lean(),
    CompetitorSearch.findOne({ workspaceId: ws, status: "queued", notBefore: { $gt: new Date() } })
      .select("message")
      .lean(),
  ]);
  const ids = [...running, ...recent].flatMap((j) => (j.companyId ? [j.companyId] : []));
  const companies = await CompetitorCompany.find({ _id: { $in: ids } }).select("legalName").lean();
  const names = new Map(companies.map((c) => [String(c._id), c.legalName]));
  const view = (j: (typeof running)[number]): SearchProgress => {
    const count = (s: string) => j.candidates.filter((c) => c.status === s).length;
    return {
      id: String(j._id),
      label: j.label,
      companyId: j.companyId ? String(j.companyId) : null,
      companyName: j.companyId ? (names.get(String(j.companyId)) ?? null) : null,
      status: j.status,
      phase: j.phase,
      checked: j.candidates.filter((c) => c.status != null).length,
      total: j.candidates.length,
      confirmed: count("confirmed"),
      probable: count("probable"),
      message: j.message ?? null,
    };
  };
  return {
    configured: hasSerperKey(),
    queued: active - running.length,
    ready: active - running.length - later,
    running: running.map(view),
    recent: recent.map(view),
    waitingReason: waiting?.message ?? null,
  };
}
