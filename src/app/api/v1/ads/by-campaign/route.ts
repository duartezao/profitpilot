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

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/ads/by-campaign?from=&to=[&store=]
 * Uma linha por dia × loja × campanha (moeda da conta de ads).
 * Adsets não são sincronizados — granularidade é a campanha.
 */
export async function GET(request: Request) {
  try {
    const ctx = await openbotContext(request);
    const params = new URL(request.url).searchParams;
    const { from, to } = requireRange(params);
    const stores = filterStores(ctx, params);
    const slugById = new Map(stores.map((s) => [s.id, s.slug]));

    const agg = await AdCampaignDay.aggregate<{
      _id: { s: unknown; d: string; p: string; id: string; c: string };
      name: string;
      spend: number;
      conversions: number;
      value: number;
    }>([
      {
        $match: {
          storeId: { $in: stores.map((s) => s.oid) },
          dateKey: { $gte: from, $lte: to },
          $or: [{ spend: { $gt: 0 } }, { conversions: { $gt: 0 } }],
        },
      },
      {
        $group: {
          _id: {
            s: "$storeId",
            d: "$dateKey",
            p: "$platform",
            id: "$campaignId",
            c: "$currency",
          },
          name: { $last: "$campaignName" },
          spend: { $sum: "$spend" },
          conversions: { $sum: "$conversions" },
          value: { $sum: "$conversionValue" },
        },
      },
    ]);

    const rows = agg
      .map((g) => {
        const store = slugById.get(String(g._id.s));
        if (!store) return null;
        const row: Record<string, unknown> = {
          date: g._id.d,
          store,
          platform: g._id.p,
          campaign: g.name || g._id.id,
          campaign_id: g._id.id,
          spend: roundMoney(g.spend),
          currency: (g._id.c || "USD").toUpperCase(),
          purchases: roundMoney(g.conversions),
          revenue: roundMoney(g.value),
        };
        if (g.spend > 0) row.roas = roundMoney(g.value / g.spend);
        return row;
      })
      .filter((r): r is Record<string, unknown> => r != null)
      .sort(
        (a, b) =>
          String(a.date).localeCompare(String(b.date)) ||
          String(a.store).localeCompare(String(b.store)) ||
          Number(b.spend) - Number(a.spend),
      );

    const { page, perPage } = pageParams(params);
    return json(paginateRows(rows, page, perPage));
  } catch (e) {
    return apiErrorResponse(e);
  }
}
