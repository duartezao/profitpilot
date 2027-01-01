"use server";

import mongoose from "mongoose";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import {
  enqueueCompanyNow,
  enqueueSearches,
  enqueueStoresForCompany,
  enqueueWeeklySync,
} from "@/lib/competitor-search/engine";
import { parseSearchInput } from "@/lib/competitor-search/rules";
import { createShare, deleteShare, setShareOwners, getShare } from "@/lib/competitor-search/share";
import type { ShareLink } from "@/lib/competitor-search/share-rules";
import { connectToDatabase } from "@/lib/db";
import { roleRank } from "@/lib/rbac";
import { CompetitorCompany } from "@/models/CompetitorCompany";

export type CompetitorActionState = { error?: string; message?: string };
export type ShareActionState = { share: ShareLink | null } | { error: string };

const MAX_LINES = 2000;
const NO_KEY = "Sem a chave do Serper só dá para pesquisar por link da loja, não por nome.";

async function editorWorkspace(): Promise<{ ws: string } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sessão inválida." };
  if (roleRank(user.role) < roleRank("editor")) return { error: "Sem permissão." };
  return { ws: user.workspaceId };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Um nome ou link por linha. */
export async function searchCompetitorsAction(text: string): Promise<CompetitorActionState> {
  const auth = await editorWorkspace();
  if ("error" in auth) return auth;
  const lines = String(text).split(/[\r\n;]+/).filter((l) => l.trim());
  if (lines.length === 0) return { error: "Escreve o nome de uma empresa ou o link de uma loja." };
  if (lines.length > MAX_LINES) return { error: `Máximo de ${MAX_LINES} linhas de cada vez.` };

  const r = await enqueueSearches(auth.ws, lines);
  if (r.queued === 0) {
    if (r.needsKey > 0 && r.alreadyQueued === 0) return { error: NO_KEY };
    return r.alreadyQueued > 0
      ? { message: "Já está na fila." }
      : { error: "Não reconheci nenhum nome de empresa ou link válido." };
  }
  const extra = [
    r.alreadyQueued ? `${r.alreadyQueued} já na fila` : "",
    r.needsKey ? `${plural(r.needsKey, "nome ignorado", "nomes ignorados")} (precisam da chave do Serper)` : "",
    r.invalid ? plural(r.invalid, "linha inválida", "linhas inválidas") : "",
  ].filter(Boolean);
  return {
    message: [plural(r.queued, "pesquisa na fila", "pesquisas na fila"), ...extra].join(" · "),
  };
}

export async function searchCompanyAgainAction(companyId: string): Promise<CompetitorActionState> {
  const auth = await editorWorkspace();
  if ("error" in auth) return auth;
  if (!mongoose.isValidObjectId(companyId)) return { error: "Empresa inválida." };
  const ok = await enqueueCompanyNow(auth.ws, companyId);
  return { message: ok ? "Pesquisa na fila" : "Já está na fila." };
}

export async function syncAllCompetitorsAction(): Promise<CompetitorActionState> {
  const auth = await editorWorkspace();
  if ("error" in auth) return auth;
  const n = await enqueueWeeklySync({ workspaceId: auth.ws, force: true, limit: 5000 });
  return { message: n ? plural(n, "pesquisa na fila", "pesquisas na fila") : "Nada para sincronizar." };
}

export async function addStoresToCompanyAction(
  companyId: string,
  text: string,
): Promise<CompetitorActionState> {
  const auth = await editorWorkspace();
  if ("error" in auth) return auth;
  if (!mongoose.isValidObjectId(companyId)) return { error: "Empresa inválida." };
  const hosts = String(text)
    .split(/[\s,;]+/)
    .map((l) => parseSearchInput(l))
    .flatMap((p) => (p?.kind === "link" ? [p.host] : []));
  if (hosts.length === 0) return { error: "Escreve pelo menos um link de loja." };
  const ok = await enqueueStoresForCompany(auth.ws, companyId, [...new Set(hosts)]);
  return ok ? { message: "Lojas na fila para confirmar" } : { error: "Empresa não encontrada." };
}

export async function removeCompanyAction(companyId: string): Promise<CompetitorActionState> {
  const auth = await editorWorkspace();
  if ("error" in auth) return auth;
  if (!mongoose.isValidObjectId(companyId)) return { error: "Empresa inválida." };
  await connectToDatabase();
  await CompetitorCompany.updateOne(
    { _id: companyId, workspaceId: auth.ws, deletedAt: null },
    { $set: { deletedAt: new Date() } },
  );
  revalidatePath("/pesquisa/mapa");
  return { message: "Empresa removida." };
}

/** Abrir dados para fora da equipa: só dono ou admin. */
async function shareAdmin(): Promise<{ ws: string; userId: string } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sessão inválida." };
  if (roleRank(user.role) < roleRank("admin")) return { error: "Sem permissão." };
  return { ws: user.workspaceId, userId: user.id };
}

export async function createShareAction(name: string, showOwners: boolean): Promise<ShareActionState> {
  const auth = await shareAdmin();
  if ("error" in auth) return auth;
  const share = await createShare(auth.ws, auth.userId, String(name), showOwners === true);
  revalidatePath("/pesquisa", "layout");
  return { share };
}

export async function setShareOwnersAction(showOwners: boolean): Promise<ShareActionState> {
  const auth = await shareAdmin();
  if ("error" in auth) return auth;
  await setShareOwners(auth.ws, showOwners === true);
  revalidatePath("/pesquisa", "layout");
  return { share: await getShare(auth.ws) };
}

export async function deleteShareAction(): Promise<ShareActionState> {
  const auth = await shareAdmin();
  if ("error" in auth) return auth;
  await deleteShare(auth.ws);
  revalidatePath("/pesquisa", "layout");
  return { share: null };
}
