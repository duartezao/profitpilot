import { loadCostResolverForStore } from "@/lib/cogs";
import {
  apiErrorResponse,
  filterStores,
  json,
  openbotContext,
  pageParams,
} from "@/lib/openbot-api";
import { paginateRows, roundMoney } from "@/lib/openbot-format";
import { ProductCost } from "@/models/ProductCost";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/product-costs?store=slug
 * Custo unitário actual (COGS) por variante — manual tem prioridade sobre Shopify.
 */
export async function GET(request: Request) {
  try {
    const ctx = await openbotContext(request);
    const params = new URL(request.url).searchParams;
    const [store] = filterStores(ctx, params, true);

    const [rows, resolve] = await Promise.all([
      ProductCost.find({ storeId: store.oid })
        .select("variantId productId title price currency manualCost")
        .sort({ title: 1 })
        .lean(),
      loadCostResolverForStore(store.oid),
    ]);

    const now = new Date();
    const products = rows.map((r) => {
      const cost = roundMoney(resolve(String(r.variantId), now));
      const p: Record<string, unknown> = { variant_id: r.variantId };
      if (r.productId) p.product_id = r.productId;
      if (r.title) p.title = r.title;
      p.cost = cost;
      if (r.price) p.price = roundMoney(r.price);
      p.currency = (r.currency ?? store.currency).toUpperCase();
      if (r.manualCost != null) p.manual = true;
      if (!cost) p.missing_cost = true;
      return p;
    });

    const { page, perPage } = pageParams(params);
    const { data, ...pg } = paginateRows(products, page, perPage);
    return json({ store: store.slug, products: data, ...pg });
  } catch (e) {
    return apiErrorResponse(e);
  }
}
