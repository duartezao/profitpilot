import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getShare } from "@/lib/competitor-search/share";
import { roleRank } from "@/lib/rbac";

/** Quem está a ver a Pesquisa PR dentro da app e o que pode fazer. */
export async function prMember() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const admin = roleRank(user.role) >= roleRank("admin");
  return {
    user,
    canEdit: roleRank(user.role) >= roleRank("editor"),
    canLink: admin,
    share: admin ? { link: await getShare(user.workspaceId) } : undefined,
  };
}

export type StoreSearch = { searchParams: Promise<{ loja?: string | string[]; pais?: string | string[] }> };

/** «?loja=» — a loja em que se clicou na lista. */
export async function storeParam(searchParams: StoreSearch["searchParams"]): Promise<string | null> {
  const { loja } = await searchParams;
  return typeof loja === "string" && loja.length <= 253 ? loja : null;
}

/** «?pais=» — o mercado em que se clicou. */
export async function marketParam(searchParams: StoreSearch["searchParams"]): Promise<string | null> {
  const { pais } = await searchParams;
  return typeof pais === "string" && /^[A-Z]{2}$/.test(pais) ? pais : null;
}
