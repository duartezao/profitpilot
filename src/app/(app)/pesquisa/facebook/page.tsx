import type { Metadata } from "next";
import { getFacebookData } from "@/lib/research-sheet/data";
import { getSheetState } from "@/lib/research-sheet/sync";
import { prMember, storeParam, type StoreSearch } from "../access";
import { FacebookClient } from "./facebook-client";

export const metadata: Metadata = {
  title: "Facebook · Pesquisa PR · ProfitPilot",
};

export const dynamic = "force-dynamic";

export default async function FacebookPage({ searchParams }: StoreSearch) {
  const { user, share, canLink } = await prMember();
  const [data, sheet, host] = await Promise.all([
    getFacebookData(user.workspaceId),
    getSheetState(user.workspaceId),
    storeParam(searchParams),
  ]);
  return <FacebookClient data={data} sheet={sheet} canLink={canLink} initialHost={host} share={share} />;
}
