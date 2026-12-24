import { fetchStoreDayFinancials } from "@/lib/metrics";
import {
  apiErrorResponse,
  json,
  openbotContext,
  requireDate,
} from "@/lib/openbot-api";
import { roundMoney } from "@/lib/openbot-format";
import {
  normalizeStoreTimezone,
  zonedEndOfDay,
  zonedStartOfDay,
} from "@/lib/store-timezone";
import { Order } from "@/models/Order";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/v1/summary/daily?date=YYYY-MM-DD — resumo compacto por loja. */
export async function GET(request: Request) {
  try {
    const ctx = await openbotContext(request);
    const params = new URL(request.url).searchParams;
    const date = requireDate(params, "date");

    const rows = await Promise.all(
      ctx.stores.map(async (s) => {
        const tz = normalizeStoreTimezone(s.ianaTimezone);
        const [fin, refundCount] = await Promise.all([
          fetchStoreDayFinancials(String(ctx.workspaceId), s.id, date),
          countRefundsInDay(s.oid, zonedStartOfDay(date, tz), zonedEndOfDay(date, tz)),
        ]);
        if (!fin) return null;
        const revenue = roundMoney(fin.revenue);
        const adSpend = roundMoney(fin.adSpend ?? 0);
        const orders = fin.orders ?? 0;
        if (!revenue && !adSpend && !orders && !refundCount) return null;
        const row: Record<string, unknown> = {
          store: s.slug,
          revenue,
          ad_spend: adSpend,
        };
        if (adSpend > 0) row.roas = roundMoney(revenue / adSpend);
        row.orders = orders;
        if (refundCount) row.refunds = refundCount;
        if (fin.refunds) row.refunds_amount = roundMoney(fin.refunds);
        row.profit = roundMoney(fin.profit);
        row.currency = ctx.baseCurrency;
        return { row, revenue, adSpend };
      }),
    );

    const ok = rows.filter((r): r is NonNullable<typeof r> => r != null);
    ok.sort((a, b) => b.revenue - a.revenue);
    const cur = ctx.baseCurrency.toLowerCase();
    return json({
      date,
      stores: ok.map((r) => r.row),
      [`total_ad_spend_${cur}`]: roundMoney(ok.reduce((t, r) => t + r.adSpend, 0)),
      [`total_revenue_${cur}`]: roundMoney(ok.reduce((t, r) => t + r.revenue, 0)),
    });
  } catch (e) {
    return apiErrorResponse(e);
  }
}

/** Nº de reembolsos emitidos no dia (data do refund, não da encomenda). */
async function countRefundsInDay(
  storeOid: import("mongoose").Types.ObjectId,
  start: Date,
  end: Date,
): Promise<number> {
  const res = await Order.aggregate<{ n: number }>([
    {
      $match: {
        storeId: storeOid,
        "refundLines.refundedAt": { $gte: start, $lte: end },
      },
    },
    { $unwind: "$refundLines" },
    { $match: { "refundLines.refundedAt": { $gte: start, $lte: end } } },
    { $count: "n" },
  ]);
  return res[0]?.n ?? 0;
}
