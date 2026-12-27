import { NextResponse } from "next/server";
import { advanceQueue } from "@/lib/competitor-search/engine";
import { authErrorResponse, requireRole, requireUser } from "@/lib/require-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** Avança a fila enquanto a página está aberta (fechada, continua no cron). */
export async function POST() {
  try {
    const user = await requireUser();
    requireRole(user, ["owner", "admin", "editor"]);
    const result = await advanceQueue({ workspaceId: user.workspaceId, budgetMs: 20_000 });
    return NextResponse.json({ result }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return authErrorResponse(e);
  }
}
