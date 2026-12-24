import {
  apiErrorResponse,
  filterStores,
  json,
  openbotContext,
  pageParams,
  requireRange,
} from "@/lib/openbot-api";
import { paginateRows, roundMoney } from "@/lib/openbot-format";
import { AdCampaignDay } from "@/models/AdCampaignDay";
import { ManualAdSpend } from "@/models/ManualAdSpend";

export const dynamic = "force-dynamic";

type Row = {
  date: string;
  store: string;
  platform: string;
  spend: number;
  currency: string;
  impressions?: number;
  clicks?: number;
  purchases?: number;
  revenue?: number;
  roas?: number;
  cpa?: number;
  source?: "manual";
};

/**
 * GET /api/v1/ads/daily?from=&to=[&store=]
 * Gasto por dia × loja × plataforma. Dados da API de ads na moeda da conta;
 * dias só com registo manual vêm com `source: "manual"` na moeda base.
 */
export async function GET(request: Request) {
  try {
    const ctx = await openbotContext(request);
    const params = new URL(request.url).searchParams;
    const { from, to } = requireRange(params);
    const stores = filterStores(ctx, params);
    const slugById = new Map(stores.map((s) => [s.id, s.slug]));
    const oids = stores.map((s) => s.oid);

    const [apiAgg, manual] = await Promise.all([
      AdCampaignDay.aggregate<{
        _id: { s: unknown; d: string; p: string; c: string };
        spend: number;
        impressions: number;
        clicks: number;
        conversions: number;
        value: number;
      }>([
        {
          $match: {
            storeId: { $in: oids },
            dateKey: { $gte: from, $lte: to },
          },
        },
        {
          $group: {
            _id: { s: "$storeId", d: "$dateKey", p: "$platform", c: "$currency" },
            spend: { $sum: "$spend" },
            impressions: { $sum: "$impressions" },
            clicks: { $sum: "$clicks" },
            conversions: { $sum: "$conversions" },
            value: { $sum: "$conversionValue" },
          },
        },
      ]),
      ManualAdSpend.find({
        storeId: { $in: oids },
        dateKey: { $gte: from, $lte: to },
        source: "manual",
      })
        .select("storeId dateKey lines")
        .lean(),
    ]);

    const rows: Row[] = [];
    const seen = new Set<string>();
    for (const g of apiAgg) {
      const store = slugById.get(String(g._id.s));
      if (!store) continue;
      if (!g.spend && !g.impressions && !g.conversions) continue;
      seen.add(`${g._id.s}:${g._id.d}:${g._id.p}`);
      rows.push(
        metricsRow({
          date: g._id.d,
          store,
          platform: g._id.p,
          currency: (g._id.c || "USD").toUpperCase(),
          spend: g.spend,
          impressions: g.impressions,
          clicks: g.clicks,
          purchases: g.conversions,
          revenue: g.value,
        }),
      );
    }

    for (const m of manual) {
      const store = slugById.get(String(m.storeId));
      if (!store) continue;
      for (const line of m.lines ?? []) {
        if (!line.amount) continue;
        if (seen.has(`${m.storeId}:${m.dateKey}:${line.platform}`)) continue;
        rows.push({
          date: m.dateKey,
          store,
          platform: line.platform,
          spend: roundMoney(line.amount),
          currency: ctx.baseCurrency,
          source: "manual",
        });
      }
    }

    rows.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.store.localeCompare(b.store) ||
        a.platform.localeCompare(b.platform),
    );
    const { page, perPage } = pageParams(params);
    return json(paginateRows(rows, page, perPage));
  } catch (e) {
    return apiErrorResponse(e);
  }
}

function metricsRow(r: {
  date: string;
  store: string;
  platform: string;
  currency: string;
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  revenue: number;
}): Row {
  const out: Row = {
    date: r.date,
    store: r.store,
    platform: r.platform,
    spend: roundMoney(r.spend),
    currency: r.currency,
  };
  if (r.impressions) out.impressions = Math.round(r.impressions);
  if (r.clicks) out.clicks = Math.round(r.clicks);
  out.purchases = roundMoney(r.purchases);
  out.revenue = roundMoney(r.revenue);
  if (r.spend > 0) out.roas = roundMoney(r.revenue / r.spend);
  if (r.purchases > 0) out.cpa = roundMoney(r.spend / r.purchases);
  return out;
}
