import { apiErrorResponse, json, openbotContext } from "@/lib/openbot-api";

export const dynamic = "force-dynamic";

/** GET /api/v1/stores — slugs aceites em `?store=`. */
export async function GET(request: Request) {
  try {
    const ctx = await openbotContext(request);
    return json({
      base_currency: ctx.baseCurrency,
      stores: ctx.stores.map((s) => ({ store: s.slug, currency: s.currency })),
    });
  } catch (e) {
    return apiErrorResponse(e);
  }
}
