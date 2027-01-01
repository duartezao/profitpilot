import "server-only";
import { createHash } from "node:crypto";
import mongoose from "mongoose";
import * as XLSX from "xlsx";
import { connectToDatabase } from "@/lib/db";
import { parseSheet, SHEET_TABS, SheetError, type SheetItem, type SheetTabs, type TabKey } from "@/lib/research-sheet/parse";
import { appStatus } from "@/lib/research-sheet/view";
import { FacebookStore } from "@/models/FacebookStore";
import { ResearchItem } from "@/models/ResearchItem";
import { ResearchSheet } from "@/models/ResearchSheet";

const MAX_BYTES = 20_000_000;
const TABS = Object.keys(SHEET_TABS) as TabKey[];
const LOCK_MS = 120_000;
/** Muda quando se passa a guardar outra coisa, para reescrever tudo uma vez. */
const SCHEMA = "1";

export type SheetState = {
  url: string;
  version: string | null;
  checkedAt: string | null;
  error: string | null;
};

const PRIVATE = "A folha não está aberta a quem tem o link. No Google Sheets: Partilhar → Qualquer pessoa com o link → Leitor.";

async function download(sheetId: string): Promise<ArrayBuffer> {
  let res: Response;
  try {
    res = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`, {
      cache: "no-store",
      signal: AbortSignal.timeout(40_000),
    });
  } catch {
    throw new SheetError("O Google não respondeu. Tenta-se outra vez daqui a pouco.");
  }
  if (res.status === 404) throw new SheetError("Esta folha já não existe.");
  if (res.status === 401 || res.status === 403) throw new SheetError(PRIVATE);
  if (!res.ok) throw new SheetError(`O Google recusou o pedido (${res.status}). Tenta-se outra vez daqui a pouco.`);
  // Folha privada: o Google responde com a página de entrar na conta
  if (!res.headers.get("content-type")?.includes("spreadsheetml")) throw new SheetError(PRIVATE);
  const body = await res.arrayBuffer();
  if (body.byteLength > MAX_BYTES) throw new SheetError("A folha é grande demais para ler.");
  return body;
}

async function readSheet(sheetId: string) {
  const file = await download(sheetId);
  const named = (name: string, key: TabKey) => name.trim().toUpperCase() === SHEET_TABS[key];
  const names = XLSX.read(file, { bookSheets: true }).SheetNames.filter((n) => TABS.some((key) => named(n, key)));
  const wb = XLSX.read(file, { sheets: names, cellFormula: false, cellHTML: false, cellText: false });
  const tab = (key: TabKey): unknown[][] => {
    const ws = wb.Sheets[names.find((n) => named(n, key)) ?? ""];
    if (!ws) throw new SheetError(`Falta o separador ${SHEET_TABS[key]} na folha.`);
    return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, blankrows: false });
  };
  const tabs: SheetTabs = { stores: tab("stores"), collections: tab("collections"), products: tab("products") };
  return parseSheet(tabs);
}

function itemFields(i: SheetItem, now: Date) {
  return {
    kind: i.kind,
    name: i.name,
    reach: i.reach,
    activeDays: i.activeDays,
    fbAdLink: i.adLink,
    storeLink: i.link,
    market: i.market,
    researchedAt: i.foundAt ?? i.checkedAt ?? now,
    gender: i.gender,
    notes: i.notes,
    status: appStatus(i.status),
    sheet: {
      domain: i.domain,
      niche: i.niche,
      status: i.status,
      kpiState: i.kpiState,
      kpiRatio: i.kpiRatio,
      storeAds: i.storeAds,
      monthlyVisits: i.monthlyVisits,
      trend: i.trend,
      price: i.price,
      model: i.model,
      targetStore: i.targetStore,
      stillActive: i.stillActive,
      checkedAt: i.checkedAt,
    },
    deletedAt: null,
  };
}

async function save(workspaceId: mongoose.Types.ObjectId, data: Awaited<ReturnType<typeof readSheet>>) {
  const now = new Date();
  await Promise.all([
    FacebookStore.bulkWrite(
      data.stores.map((s) => ({
        updateOne: {
          filter: { workspaceId, domain: s.domain },
          update: { $set: { ...s, deletedAt: null } },
          upsert: true,
        },
      })),
      { ordered: false },
    ),
    ResearchItem.bulkWrite(
      data.items.map((i) => ({
        updateOne: {
          filter: { workspaceId, sheetRef: i.ref },
          update: { $set: itemFields(i, now) },
          upsert: true,
        },
      })),
      { ordered: false },
    ),
  ]);
  // O que saiu da folha sai da app; o que foi criado à mão (sem sheetRef) não se toca
  await Promise.all([
    FacebookStore.updateMany(
      { workspaceId, deletedAt: null, domain: { $nin: data.stores.map((s) => s.domain) } },
      { $set: { deletedAt: now } },
    ),
    ResearchItem.updateMany(
      { workspaceId, deletedAt: null, sheetRef: { $type: "string", $nin: data.items.map((i) => i.ref) } },
      { $set: { deletedAt: now } },
    ),
  ]);
}

const toState = (d: { sheetId: string; version?: string | null; checkedAt?: Date | null; error?: string | null }): SheetState => ({
  url: `https://docs.google.com/spreadsheets/d/${d.sheetId}/edit`,
  version: d.version ?? null,
  checkedAt: d.checkedAt?.toISOString() ?? null,
  error: d.error ?? null,
});

export async function getSheetState(workspaceId: string): Promise<SheetState | null> {
  await connectToDatabase();
  const doc = await ResearchSheet.findOne({ workspaceId: new mongoose.Types.ObjectId(workspaceId) }).lean();
  return doc ? toState(doc) : null;
}

/** Lê a folha se a última leitura tiver mais de `maxAgeMs`. Só escreve quando algo mudou. */
export async function syncResearchSheet(workspaceId: string, maxAgeMs: number): Promise<SheetState | null> {
  await connectToDatabase();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const now = new Date();
  const doc = await ResearchSheet.findOneAndUpdate(
    {
      workspaceId: ws,
      $and: [
        { $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }] },
        { $or: [{ triedAt: null }, { triedAt: { $lte: new Date(now.getTime() - maxAgeMs) } }] },
      ],
    },
    { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS), triedAt: now } },
    { returnDocument: "after" },
  ).lean();
  if (!doc) return getSheetState(workspaceId);

  // Se entretanto trocarem de folha, este resultado já não conta
  const mine = { _id: doc._id, sheetId: doc.sheetId };
  try {
    const data = await readSheet(doc.sheetId);
    const version = createHash("sha256").update(SCHEMA + JSON.stringify(data)).digest("hex").slice(0, 16);
    if (version !== doc.version && (await ResearchSheet.exists(mine))) await save(ws, data);
    await ResearchSheet.updateOne(mine, { $set: { version, checkedAt: new Date(), error: null, lockedUntil: null } });
  } catch (e) {
    if (!(e instanceof SheetError)) console.error("[research-sheet]", e);
    const error = e instanceof SheetError ? e.message : "Não foi possível ler a folha. Tenta-se outra vez daqui a pouco.";
    await ResearchSheet.updateOne(mine, { $set: { error, lockedUntil: null } });
  }
  return getSheetState(workspaceId);
}

/** Liga (ou troca) a folha. Só fica guardada se der para a ler. */
export async function linkResearchSheet(workspaceId: string, sheetId: string): Promise<void> {
  await readSheet(sheetId);
  await connectToDatabase();
  await ResearchSheet.updateOne(
    { workspaceId: new mongoose.Types.ObjectId(workspaceId) },
    { $set: { sheetId, version: null, checkedAt: null, triedAt: null, error: null, lockedUntil: null } },
    { upsert: true },
  );
  await syncResearchSheet(workspaceId, 0);
}

export async function syncAllResearchSheets(maxAgeMs: number): Promise<{ sheets: number; failed: number }> {
  await connectToDatabase();
  const docs = await ResearchSheet.find({}).select("workspaceId").lean();
  let failed = 0;
  for (const d of docs) {
    const state = await syncResearchSheet(String(d.workspaceId), maxAgeMs);
    if (state?.error) failed++;
  }
  return { sheets: docs.length, failed };
}
