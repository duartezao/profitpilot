import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MapaClient } from "@/app/(app)/pesquisa/mapa/mapa-client";
import { getSharedMap } from "@/lib/competitor-search/share";

export const metadata: Metadata = {
  title: "Google Competitors",
  description: "Empresas e lojas concorrentes no Google.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/** Página pública só de leitura: quem tem o link vê, sem conta. */
export default async function PartilhaPage({ params }: { params: Promise<{ slug: string }> }) {
  const shared = await getSharedMap((await params).slug);
  if (!shared) notFound();
  return (
    <main className="min-h-dvh p-4 sm:p-5 lg:p-6">
      <MapaClient data={shared.data} canEdit={false} shared={{ showOwners: shared.showOwners }} />
    </main>
  );
}
