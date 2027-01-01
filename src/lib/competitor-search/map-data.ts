import "server-only";
import mongoose from "mongoose";
import { todayKey } from "@/lib/competitor-ads/normalize";
import { searchTransparencyByDomain } from "@/lib/competitor-ads/transparency";
import { isGenericCompanyName } from "@/lib/competitor-search/legal-names";
import type { MapCompany, MapData, MapStore } from "@/lib/competitor-search/map-types";
import { connectToDatabase } from "@/lib/db";
import { CompetitorAdSnapshot } from "@/models/CompetitorAdSnapshot";
import { CompetitorCompany } from "@/models/CompetitorCompany";
import { CompetitorDomain } from "@/models/CompetitorDomain";
import { CompetitorLink } from "@/models/CompetitorLink";

type Id = mongoose.Types.ObjectId;

/** Lojas a mostrar: verificadas, ou registos antigos ainda por verificar. */
const VISIBLE = {
  deletedAt: null,
  $or: [
    { matchStatus: { $in: ["confirmed" as const, "probable" as const, "no_owner" as const] } },
    { matchStatus: null, isShopify: true },
  ],
};

export async function refreshCompanyAggregates(ws: Id, companyId: Id): Promise<void> {
  const stores = await CompetitorDomain.find({ workspaceId: ws, companyId, ...VISIBLE })
    .select("country activeAdCount")
    .lean();
  await CompetitorCompany.updateOne(
    { _id: companyId },
    {
      $set: {
        storeCount: stores.length,
        activeAdCount: stores.reduce((s, d) => s + (d.activeAdCount ?? 0), 0),
        countries: [...new Set(stores.flatMap((d) => (d.country ? [d.country] : [])))].sort(),
      },
    },
  );
}

/** Anúncios activos de uma loja no Google Ads Transparency. */
export async function refreshDomainAds(ws: Id, domain: { _id: Id; host: string }): Promise<void> {
  const ads = await searchTransparencyByDomain(domain.host);
  // Bloqueado ou sem fornecedor: manter o último valor conhecido
  if (/429|captcha|SERPAPI_API_KEY/i.test(ads.note ?? "")) return;
  const dateKey = todayKey();
  const key = { workspaceId: ws, domainId: domain._id, dateKey };
  await CompetitorAdSnapshot.updateOne(
    key,
    {
      $set: {
        ...key,
        host: domain.host,
        advertiserName: ads.advertisers[0] ?? null,
        advertiserVerified: ads.creatives.some((c) => c.advertiserVerified),
        activeAdCount: ads.activeAdCount,
        creatives: ads.creatives,
        rawNote: ads.note,
      },
    },
    { upsert: true },
  );
  await CompetitorDomain.updateOne(
    { _id: domain._id },
    { $set: { activeAdCount: ads.activeAdCount, advertisers: ads.advertisers } },
  );
}

export async function getCompetitorMapData(workspaceId: string): Promise<MapData> {
  await connectToDatabase();
  const ws = new mongoose.Types.ObjectId(workspaceId);
  const [companies, domains, links, snaps] = await Promise.all([
    CompetitorCompany.find({ workspaceId: ws, deletedAt: null }).lean(),
    CompetitorDomain.find({ workspaceId: ws, ...VISIBLE }).lean(),
    CompetitorLink.find({
      workspaceId: ws,
      fromType: "company",
      toType: "domain",
      kind: { $in: ["same_legal", "suspected_cluster"] },
      // Só ligações do motor actual (as antigas não guardam o motivo)
      "meta.reason": { $exists: true },
    })
      .select("fromId toId")
      .lean(),
    CompetitorAdSnapshot.aggregate<{
      _id: Id;
      creatives: Array<{ landingUrl?: string | null }>;
    }>([
      { $match: { workspaceId: ws } },
      { $sort: { dateKey: -1 } },
      { $group: { _id: "$domainId", creatives: { $first: "$creatives" } } },
    ]),
  ]);

  const companyIds = new Set(companies.map((c) => String(c._id)));
  const owners = new Map<string, Set<string>>();
  const link = (domainId: string, companyId: string) => {
    if (!companyIds.has(companyId)) return;
    const set = owners.get(domainId) ?? new Set<string>();
    set.add(companyId);
    owners.set(domainId, set);
  };
  // O dono principal entra primeiro
  for (const d of domains) if (d.companyId) link(String(d._id), String(d.companyId));
  for (const l of links) link(String(l.toId), String(l.fromId));

  const creatives = new Map(snaps.map((s) => [String(s._id), s.creatives ?? []]));
  const stores: MapStore[] = domains.map((d) => {
    const ads = creatives.get(String(d._id)) ?? [];
    return {
      id: String(d._id),
      host: d.host,
      companyIds: [...(owners.get(String(d._id)) ?? [])],
      brandName: d.brandName ?? null,
      niche: d.niche ?? null,
      campaigns: d.campaigns ?? null,
      notes: d.notes ?? null,
      advertisers: d.advertisers ?? [],
      country: d.country ?? null,
      status: (d.matchStatus ?? "unchecked") as MapStore["status"],
      reason: d.matchReason ?? null,
      foundOn: d.foundOn ?? null,
      state: (d.storeState ?? null) as MapStore["state"],
      activeAdCount: d.activeAdCount ?? 0,
      adsKnown: Boolean(d.adsCheckedAt) || (d.activeAdCount ?? 0) > 0,
      creativeCount: ads.length,
      landingUrls: [
        ...new Set(ads.flatMap((c) => (c.landingUrl ? [c.landingUrl] : []))),
      ].slice(0, 20),
      lastCheckedAt: d.lastScannedAt?.toISOString() ?? null,
    };
  });

  const withStores = new Set(stores.flatMap((s) => s.companyIds));
  const list: MapCompany[] = companies
    // «INTERNATIONAL LIMITED» sem lojas: restos do motor antigo
    .filter((c) => withStores.has(String(c._id)) || !isGenericCompanyName(c.legalName))
    .map((c) => ({
      id: String(c._id),
      name: c.legalName,
      ownerName: c.ownerName || null,
      hqCountry: c.hqCountry ?? null,
      hqRegion: c.hqRegion ?? null,
      hqSource: (c.hqSource ?? null) as MapCompany["hqSource"],
      lastSearchedAt: c.lastSearchedAt?.toISOString() ?? null,
      nextSyncAt: c.nextSyncAt?.toISOString() ?? null,
    }));

  return { companies: list, stores };
}
