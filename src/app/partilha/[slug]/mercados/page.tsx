import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MercadosClient } from "@/app/(app)/pesquisa/mercados/mercados-client";
import { getCompetitorMapData } from "@/lib/competitor-search/map-data";
import { openShare } from "@/lib/competitor-search/share";
import { publicFacebookData, publicMapData } from "@/lib/competitor-search/share-rules";
import { getFacebookData } from "@/lib/research-sheet/data";
import { unifyStores } from "@/lib/research-sheet/unified";

export const metadata: Metadata = {
  title: "Mercados · Pesquisa PR",
  description: "Lojas, coleções e produtos concorrentes no Google e no Facebook.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function PartilhaMercadosPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const share = await openShare(slug);
  if (!share) notFound();
  const [google, facebook] = await Promise.all([
    getCompetitorMapData(share.workspaceId),
    getFacebookData(share.workspaceId),
  ]);
  return (
    <MercadosClient
      stores={unifyStores(publicMapData(google, share.showOwners), publicFacebookData(facebook))}
      shared={{ slug, showOwners: share.showOwners }}
    />
  );
}
