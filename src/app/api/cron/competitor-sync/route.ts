import { NextResponse } from "next/server";
import { advanceQueue, enqueueWeeklySync } from "@/lib/competitor-search/engine";
import { timingSafeStringEqual } from "@/lib/timing-safe";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const RUN_MS = 200_000;
const STEP_MS = 60_000;
const SEARCHES_IN_PARALLEL = 3;

/**
 * Google Competitors: põe na fila o que não é visto há 7 dias e avança a fila.
 * Corre de 15 em 15 min para uma lista grande se distribuir por várias chamadas.
 * Authorization: Bearer CRON_SECRET
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 500 });
  }
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!provided || !timingSafeStringEqual(provided, secret)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const stopAt = Date.now() + RUN_MS;
  const queued = await enqueueWeeklySync();
  let steps = 0;
  const worker = async () => {
    while (Date.now() < stopAt) {
      const result = await advanceQueue({
        budgetMs: Math.min(STEP_MS, stopAt - Date.now()),
      });
      if (result !== "worked") return;
      steps++;
    }
  };
  await Promise.all(Array.from({ length: SEARCHES_IN_PARALLEL }, worker));

  return NextResponse.json({ ok: true, queued, steps }, { headers: { "Cache-Control": "no-store" } });
}
