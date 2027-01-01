import type { Metadata } from "next";
import { getCompetitorMapData } from "@/lib/competitor-search/map-data";
import { prMember, storeParam, type StoreSearch } from "../access";
import { MapaClient } from "./mapa-client";

export const metadata: Metadata = {
  title: "Google · Pesquisa PR · ProfitPilot",
};

export const dynamic = "force-dynamic";

export default async function PesquisaMapaPage({ searchParams }: StoreSearch) {
  const { user, canEdit, share } = await prMember();
  const [data, host] = await Promise.all([getCompetitorMapData(user.workspaceId), storeParam(searchParams)]);
  return <MapaClient data={data} canEdit={canEdit} initialHost={host} share={share} />;
}
