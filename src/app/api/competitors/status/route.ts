import { NextResponse } from "next/server";
import { getQueueStatus } from "@/lib/competitor-search/engine";
import { authErrorResponse, requireUser } from "@/lib/require-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireUser();
    return NextResponse.json(await getQueueStatus(user.workspaceId), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return authErrorResponse(e);
  }
}
