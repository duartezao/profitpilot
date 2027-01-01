import type { Metadata } from "next";
import { getCompetitorMapData } from "@/lib/competitor-search/map-data";
import { listResearchItems } from "@/lib/research";
import { getFacebookData } from "@/lib/research-sheet/data";
import { getSheetState } from "@/lib/research-sheet/sync";
import { unifyStores } from "@/lib/research-sheet/unified";
import { prMember } from "./access";
import { ListaClient } from "./lista-client";

export const metadata: Metadata = {
  title: "Pesquisa PR · ProfitPilot",
};

export const dynamic = "force-dynamic";

export default async function PesquisaPage() {
  const { user, canEdit, canLink, share } = await prMember();
  const [google, facebook, entries, sheet] = await Promise.all([
    getCompetitorMapData(user.workspaceId),
    getFacebookData(user.workspaceId),
    listResearchItems(user),
    getSheetState(user.workspaceId),
  ]);
  return (
    <ListaClient
      stores={unifyStores(google, facebook)}
      entries={entries}
      sheet={sheet}
      canEdit={canEdit}
      canLink={canLink}
      share={share}
    />
  );
}
