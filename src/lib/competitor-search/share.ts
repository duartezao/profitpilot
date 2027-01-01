import "server-only";
import { randomBytes } from "node:crypto";
import { isShareSlug, shareName, type ShareLink } from "@/lib/competitor-search/share-rules";
import { connectToDatabase } from "@/lib/db";
import { CompetitorShare } from "@/models/CompetitorShare";

export async function getShare(workspaceId: string): Promise<ShareLink | null> {
  await connectToDatabase();
  const share = await CompetitorShare.findOne({ workspaceId }).lean();
  return share ? { slug: share.slug, showOwners: share.showOwners } : null;
}

/** Cria o link; se já havia um, o antigo deixa de funcionar. */
export async function createShare(
  workspaceId: string,
  userId: string,
  name: string,
  showOwners: boolean,
): Promise<ShareLink> {
  await connectToDatabase();
  const slug = `${shareName(name)}-${randomBytes(12).toString("base64url")}`;
  await CompetitorShare.updateOne(
    { workspaceId },
    { $set: { slug, showOwners, createdBy: userId } },
    { upsert: true },
  );
  return { slug, showOwners };
}

export async function setShareOwners(workspaceId: string, showOwners: boolean): Promise<void> {
  await connectToDatabase();
  await CompetitorShare.updateOne({ workspaceId }, { $set: { showOwners } });
}

export async function deleteShare(workspaceId: string): Promise<void> {
  await connectToDatabase();
  await CompetitorShare.deleteOne({ workspaceId });
}

/** De quem é o link; null = link desligado ou inexistente. */
export async function openShare(slug: string): Promise<{ workspaceId: string; showOwners: boolean } | null> {
  if (!isShareSlug(slug)) return null;
  await connectToDatabase();
  const share = await CompetitorShare.findOne({ slug }).lean();
  return share ? { workspaceId: String(share.workspaceId), showOwners: share.showOwners } : null;
}
