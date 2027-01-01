import type { Metadata } from "next";
import { getCompetitorMapData } from "@/lib/competitor-search/map-data";
import { getFacebookData } from "@/lib/research-sheet/data";
import { unifyStores } from "@/lib/research-sheet/unified";
import { prMember } from "../access";
import { MercadosClient } from "./mercados-client";

export const metadata: Metadata = {
  title: "Mercados · Pesquisa PR · ProfitPilot",
};

export const dynamic = "force-dynamic";

export default async function MercadosPage() {
  const { user, share } = await prMember();
  const [google, facebook] = await Promise.all([
    getCompetitorMapData(user.workspaceId),
    getFacebookData(user.workspaceId),
  ]);
  return <MercadosClient stores={unifyStores(google, facebook)} share={share} />;
}
