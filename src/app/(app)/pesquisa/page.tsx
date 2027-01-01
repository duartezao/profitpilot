import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PesquisaClient } from "./pesquisa-client";
import { getCurrentUser } from "@/lib/auth";
import { roleRank } from "@/lib/rbac";
import { listResearchItems } from "@/lib/research";
import { getSheetState } from "@/lib/research-sheet/sync";

export const metadata: Metadata = {
  title: "Pesquisa PR · ProfitPilot",
};

export const dynamic = "force-dynamic";

export default async function PesquisaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [rows, sheet] = await Promise.all([listResearchItems(user), getSheetState(user.workspaceId)]);

  return (
    <PesquisaClient
      rows={rows}
      sheet={sheet}
      canEdit={roleRank(user.role) >= roleRank("editor")}
      canLink={roleRank(user.role) >= roleRank("admin")}
    />
  );
}
