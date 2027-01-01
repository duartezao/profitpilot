import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getCompetitorMapData } from "@/lib/competitor-search/map-data";
import { getShare } from "@/lib/competitor-search/share";
import { roleRank } from "@/lib/rbac";
import { MapaClient } from "./mapa-client";

export const metadata: Metadata = {
  title: "Google Competitors · Pesquisa PR · ProfitPilot",
};

export const dynamic = "force-dynamic";

export default async function PesquisaMapaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const canShare = roleRank(user.role) >= roleRank("admin");
  const [data, share] = await Promise.all([
    getCompetitorMapData(user.workspaceId),
    canShare ? getShare(user.workspaceId) : null,
  ]);
  return (
    <MapaClient
      data={data}
      canEdit={roleRank(user.role) >= roleRank("editor")}
      share={canShare ? { link: share } : undefined}
    />
  );
}
