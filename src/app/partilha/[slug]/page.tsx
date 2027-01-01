import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ListaClient } from "@/app/(app)/pesquisa/lista-client";
import { getCompetitorMapData } from "@/lib/competitor-search/map-data";
import { openShare } from "@/lib/competitor-search/share";
import { publicEntries, publicFacebookData, publicMapData } from "@/lib/competitor-search/share-rules";
import { listResearchItems } from "@/lib/research";
import { getFacebookData } from "@/lib/research-sheet/data";
import { unifyStores } from "@/lib/research-sheet/unified";

export const metadata: Metadata = {
  title: "Pesquisa PR",
  description: "Lojas, coleções e produtos concorrentes no Google e no Facebook.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/** Página pública só de leitura: quem tem o link vê, sem conta. */
export default async function PartilhaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const share = await openShare(slug);
  if (!share) notFound();
  const [google, facebook, entries] = await Promise.all([
    getCompetitorMapData(share.workspaceId),
    getFacebookData(share.workspaceId),
    listResearchItems(share),
  ]);
  return (
    <ListaClient
      stores={unifyStores(publicMapData(google, share.showOwners), publicFacebookData(facebook))}
      entries={publicEntries(entries)}
      sheet={null}
      canEdit={false}
      canLink={false}
      shared={{ slug, showOwners: share.showOwners }}
    />
  );
}
