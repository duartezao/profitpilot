import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/require-auth";
import { syncResearchSheet } from "@/lib/research-sheet/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Com a página aberta a folha é lida de minuto a minuto; `?now=1` é o botão «Atualizar agora». */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const now = new URL(request.url).searchParams.get("now") === "1";
    const sheet = await syncResearchSheet(user.workspaceId, now ? 5_000 : 50_000);
    return NextResponse.json({ sheet }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return authErrorResponse(e);
  }
}
