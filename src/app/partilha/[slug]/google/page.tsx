import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { storeParam, type StoreSearch } from "@/app/(app)/pesquisa/access";
import { MapaClient } from "@/app/(app)/pesquisa/mapa/mapa-client";
import { getCompetitorMapData } from "@/lib/competitor-search/map-data";
import { openShare } from "@/lib/competitor-search/share";
import { publicMapData } from "@/lib/competitor-search/share-rules";

export const metadata: Metadata = {
  title: "Google · Pesquisa PR",
  description: "Lojas, coleções e produtos concorrentes no Google e no Facebook.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function PartilhaGooglePage({ params, searchParams }: { params: Promise<{ slug: string }> } & StoreSearch) {
  const { slug } = await params;
  const share = await openShare(slug);
  if (!share) notFound();
  const [data, host] = await Promise.all([getCompetitorMapData(share.workspaceId), storeParam(searchParams)]);
  return (
    <MapaClient
      data={publicMapData(data, share.showOwners)}
      canEdit={false}
      initialHost={host}
      shared={{ slug, showOwners: share.showOwners }}
    />
  );
}
