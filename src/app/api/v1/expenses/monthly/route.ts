import { expenseAmountForPeriod } from "@/lib/expense-proration";
import type { ExpenseFrequency } from "@/lib/expense-constants";
import {
  apiErrorResponse,
  json,
  openbotContext,
  requireMonth,
} from "@/lib/openbot-api";
import { roundMoney } from "@/lib/openbot-format";
import { Expense } from "@/models/Expense";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/expenses/monthly?month=YYYY-MM
 * Despesas operacionais cobradas no mês (mensais, anuais no mês de cobrança,
 * pontuais com data no mês). `amount` na moeda original; total na moeda base.
 */
export async function GET(request: Request) {
  try {
    const ctx = await openbotContext(request);
    const params = new URL(request.url).searchParams;
    const month = requireMonth(params);
    const [y, m] = month.split("-").map(Number);
    const start = new Date(y, m - 1, 1, 0, 0, 0, 0);
    const end = new Date(y, m, 0, 23, 59, 59, 999);
    const lastKey = `${month}-${String(end.getDate()).padStart(2, "0")}`;

    const slugById = new Map(ctx.stores.map((s) => [s.id, s.slug]));
    const expenses = await Expense.find({
      workspaceId: ctx.workspaceId,
      deletedAt: null,
      startDateKey: { $lte: lastKey },
      $or: [{ endDateKey: null }, { endDateKey: { $gte: `${month}-01` } }],
    })
      .select("name category amount currency amountBase frequency startDateKey endDateKey storeId")
      .sort({ category: 1, name: 1 })
      .lean();

    let totalBase = 0;
    const items: Record<string, unknown>[] = [];
    for (const e of expenses) {
      const base = {
        frequency: e.frequency as ExpenseFrequency,
        startDateKey: e.startDateKey,
        endDateKey: e.endDateKey,
      };
      const amountBase = expenseAmountForPeriod(
        { ...base, amountBase: e.amountBase },
        start,
        end,
      );
      if (amountBase <= 0) continue;
      const amount = expenseAmountForPeriod(
        { ...base, amountBase: e.amount },
        start,
        end,
      );
      totalBase += amountBase;
      const item: Record<string, unknown> = {
        category: e.category,
        description: e.name,
        amount: roundMoney(amount),
        currency: (e.currency ?? "EUR").toUpperCase(),
      };
      if (item.currency !== ctx.baseCurrency) item.amount_base = roundMoney(amountBase);
      if (e.frequency !== "monthly") item.frequency = e.frequency;
      const store = e.storeId ? slugById.get(String(e.storeId)) : undefined;
      if (store) item.store = store;
      items.push(item);
    }

    return json({
      month,
      items,
      [`total_${ctx.baseCurrency.toLowerCase()}`]: roundMoney(totalBase),
    });
  } catch (e) {
    return apiErrorResponse(e);
  }
}
