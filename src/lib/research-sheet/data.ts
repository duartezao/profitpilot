import "server-only";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db";
import { kpiLabel, type FbItem, type FbStoreRow } from "@/lib/research-sheet/view";
import { FacebookStore } from "@/models/FacebookStore";
import { ResearchItem } from "@/models/ResearchItem";

export type FacebookData = { stores: FbStoreRow[]; items: FbItem[] };

export async function getFacebookData(workspaceId: string): Promise<FacebookData> {
  await connectToDatabase();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const [stores, items] = await Promise.all([
    FacebookStore.find({ workspaceId: ws, deletedAt: null }).lean(),
    ResearchItem.find({ workspaceId: ws, deletedAt: null, sheetRef: { $type: "string" } }).select("-notes").lean(),
  ]);
  return {
    stores: stores.map((s) => ({
      host: s.domain,
      name: s.name,
      market: s.market,
      niche: s.niche,
      model: s.model,
      signals: s.signals,
      productCount: s.productCount ?? null,
      activeAds: s.activeAds ?? null,
      monthlyVisits: s.monthlyVisits ?? null,
      age: s.age,
      bestCategory: s.bestCategory,
      priceRange: s.priceRange,
      state: s.state,
      checkedAt: s.checkedAt?.toISOString() ?? null,
      notes: s.notes,
    })),
    items: items.map((i) => ({
      id: String(i._id),
      ref: i.sheetRef ?? "",
      kind: i.kind === "collection" ? "collection" : "product",
      name: i.name,
      host: i.sheet?.domain ?? "",
      link: i.storeLink,
      adLink: i.fbAdLink,
      reach: i.reach ?? null,
      activeDays: i.activeDays ?? null,
      storeAds: i.sheet?.storeAds ?? null,
      monthlyVisits: i.sheet?.monthlyVisits ?? null,
      market: i.market,
      niche: i.sheet?.niche ?? "",
      model: i.sheet?.model ?? "",
      kpi: kpiLabel(i.sheet?.kpiState ?? ""),
      kpiRatio: i.sheet?.kpiRatio ?? null,
      status: i.sheet?.status ?? "",
      active: i.sheet?.stillActive !== false && i.status !== "rejected",
      trend: i.sheet?.trend ?? "",
      price: i.sheet?.price ?? null,
      targetStore: i.sheet?.targetStore ?? "",
      foundAt: i.researchedAt.toISOString(),
    })),
  };
}
