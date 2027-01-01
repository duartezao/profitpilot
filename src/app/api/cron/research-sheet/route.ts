import { NextResponse } from "next/server";
import { syncAllResearchSheets } from "@/lib/research-sheet/sync";
import { timingSafeStringEqual } from "@/lib/timing-safe";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Traz as alterações da folha Google mesmo sem ninguém na app. Authorization: Bearer CRON_SECRET */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 500 });
  }
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!provided || !timingSafeStringEqual(provided, secret)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const result = await syncAllResearchSheets(4 * 60_000);
  return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}
