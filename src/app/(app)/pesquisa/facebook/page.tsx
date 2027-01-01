import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { roleRank } from "@/lib/rbac";
import { getFacebookData } from "@/lib/research-sheet/data";
import { getSheetState } from "@/lib/research-sheet/sync";
import { FacebookClient } from "./facebook-client";

export const metadata: Metadata = {
  title: "Facebook Competitors · Pesquisa PR · ProfitPilot",
};

export const dynamic = "force-dynamic";

export default async function FacebookCompetitorsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [data, sheet] = await Promise.all([getFacebookData(user.workspaceId), getSheetState(user.workspaceId)]);
  return <FacebookClient data={data} sheet={sheet} canLink={roleRank(user.role) >= roleRank("admin")} />;
}
