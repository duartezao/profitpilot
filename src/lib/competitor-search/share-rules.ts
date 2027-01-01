import type { MapData } from "@/lib/competitor-search/map-types";
import type { ResearchItemView } from "@/lib/research";
import type { FacebookData } from "@/lib/research-sheet/data";

/** Regras do link público (puro). */

export type ShareLink = { slug: string; showOwners: boolean };

/** Nome escolhido → parte legível do endereço («Loja do João» → «loja-do-joao»). */
export function shareName(text: string): string {
  const name = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
  return name || "competitors";
}

export const isShareSlug = (slug: string) => /^[a-z0-9-]{1,40}-[\w-]{16}$/.test(slug);

/** O que sai para fora: nunca notas internas nem dados da sincronização. */
export function publicMapData(data: MapData, showOwners: boolean): MapData {
  return {
    companies: data.companies.map((c) => ({
      ...c,
      ownerName: showOwners ? c.ownerName : null,
      lastSearchedAt: null,
      nextSyncAt: null,
    })),
    stores: data.stores.map((s) => ({
      ...s,
      notes: null,
      reason: null,
      advertisers: showOwners ? s.advertisers : [],
    })),
  };
}

/** Sem notas nem a loja nossa a que cada coleção se destina. */
export function publicFacebookData(data: FacebookData): FacebookData {
  return {
    stores: data.stores.map((s) => ({ ...s, notes: "" })),
    items: data.items.map((i) => ({ ...i, targetStore: "" })),
  };
}

/** Sem notas, ângulos nem quem criou. */
export function publicEntries(entries: ResearchItemView[]): ResearchItemView[] {
  return entries.map((e) => ({ ...e, notes: "", angle: "", createdByName: null }));
}
