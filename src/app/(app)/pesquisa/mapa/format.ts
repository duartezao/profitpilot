import { countryName } from "@/lib/competitor-search/geo";
import type { MapCompany, MapStore } from "@/lib/competitor-search/map-types";

export const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("pt-PT")} ${n === 1 ? one : many}`;

export const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "short" }) : null;

export function headquarters(c: MapCompany): string {
  if (!c.hqCountry) return "Sede desconhecida";
  const country = countryName(c.hqCountry);
  return c.hqRegion ? `${c.hqRegion}, ${country}` : country;
}

export const totalAds = (stores: MapStore[]) => stores.reduce((n, s) => n + s.activeAdCount, 0);

export type Sort = "stores" | "ads" | "name";
