import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { storeParam, type StoreSearch } from "@/app/(app)/pesquisa/access";
import { FacebookClient } from "@/app/(app)/pesquisa/facebook/facebook-client";
import { openShare } from "@/lib/competitor-search/share";
import { publicFacebookData } from "@/lib/competitor-search/share-rules";
import { getFacebookData } from "@/lib/research-sheet/data";

export const metadata: Metadata = {
  title: "Facebook · Pesquisa PR",
  description: "Lojas, coleções e produtos concorrentes no Google e no Facebook.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function PartilhaFacebookPage({ params, searchParams }: { params: Promise<{ slug: string }> } & StoreSearch) {
  const { slug } = await params;
  const share = await openShare(slug);
  if (!share) notFound();
  const [data, host] = await Promise.all([getFacebookData(share.workspaceId), storeParam(searchParams)]);
  return (
    <FacebookClient
      data={publicFacebookData(data)}
      sheet={null}
      canLink={false}
      initialHost={host}
      shared={{ slug, showOwners: share.showOwners }}
    />
  );
}
