/** Coordenadas para o globo (centro aproximado de cada país / estado). */
import { COUNTRY_NAMES } from "@/lib/competitor-search/country-names";
import type { MapStore } from "@/lib/competitor-search/map-types";

export type LatLng = { lat: number; lng: number };

/** [lat, lng, raio em graus onde espalhar as lojas] */
const COUNTRY: Record<string, [number, number, number]> = {
  AE: [24, 54, 1], AR: [-34, -64, 5], AT: [47.5, 14.3, 1.2], AU: [-25, 134, 9], BE: [50.6, 4.6, 0.8],
  BG: [42.7, 25.3, 1.2], BR: [-10, -52, 9], CA: [56, -100, 9], CH: [46.8, 8.2, 0.8], CL: [-33.5, -71, 2],
  CN: [35, 104, 8], CY: [35, 33.2, 0.4], CZ: [49.8, 15.4, 1.1], DE: [51.1, 10.3, 2.4], DK: [56, 9.4, 0.9],
  EE: [58.7, 25.6, 0.8], ES: [40, -3.6, 3], FI: [63, 26, 2.6], FR: [46.6, 2.4, 3], GB: [53, -1.6, 2.2],
  GR: [39.2, 22.4, 1.4], HK: [22.3, 114.2, 0.4], HR: [45.3, 16.2, 0.9], HU: [47.2, 19.4, 1.1],
  ID: [-2, 113, 5], IE: [53.2, -8, 1.1], IL: [31.5, 34.9, 0.6], IN: [22, 79, 6], IS: [64.9, -18.6, 1.3],
  IT: [42.8, 12.6, 2], JP: [36.5, 138, 2.6], KR: [36.4, 127.9, 1.2], LT: [55.3, 23.9, 0.9],
  LU: [49.8, 6.1, 0.3], LV: [56.9, 24.8, 0.9], MT: [35.9, 14.4, 0.2], MX: [23.6, -102, 4.5],
  MY: [4, 102.2, 1.5], NL: [52.2, 5.5, 0.9], NO: [61.5, 9, 2.2], NZ: [-41.5, 173, 2.5], PH: [13, 122, 3],
  PL: [52, 19.3, 2.2], PT: [39.6, -8.1, 1], RO: [45.9, 25, 1.8], RS: [44.2, 20.8, 1], SA: [24, 45, 4],
  SE: [61.5, 15.5, 2.6], SG: [1.35, 103.8, 0.2], SI: [46.1, 14.8, 0.4], SK: [48.7, 19.5, 0.8],
  TH: [15.5, 101, 2.5], TR: [39, 35, 3], UA: [49, 31.4, 3], US: [39.5, -98.5, 9], VN: [16, 107.5, 2.5],
  ZA: [-29, 25, 3.5],
};

const US_REGION: Record<string, [number, number]> = {
  Alabama: [32.8, -86.8], Alaska: [64, -152], Arizona: [34.3, -111.7], Arkansas: [34.8, -92.4],
  California: [37.2, -119.5], Colorado: [39, -105.5], Connecticut: [41.6, -72.7], Delaware: [39, -75.5],
  Florida: [28.5, -82.4], Georgia: [32.6, -83.4], Hawaii: [20.8, -156.3], Idaho: [44.3, -114.6],
  Illinois: [40, -89.2], Indiana: [39.9, -86.3], Iowa: [42, -93.5], Kansas: [38.5, -98.4],
  Kentucky: [37.5, -85.3], Louisiana: [31, -92], Maine: [45.3, -69.2], Maryland: [39, -76.8],
  Massachusetts: [42.2, -71.8], Michigan: [44.3, -85.4], Minnesota: [46.3, -94.3],
  Mississippi: [32.7, -89.7], Missouri: [38.4, -92.5], Montana: [47, -109.6], Nebraska: [41.5, -99.8],
  Nevada: [39.3, -116.6], "New Hampshire": [43.7, -71.6], "New Jersey": [40.2, -74.7],
  "New Mexico": [34.4, -106.1], "New York": [42.9, -75.5], "North Carolina": [35.5, -79.4],
  "North Dakota": [47.4, -100.5], Ohio: [40.3, -82.8], Oklahoma: [35.6, -97.5], Oregon: [43.9, -120.6],
  Pennsylvania: [40.9, -77.8], "Rhode Island": [41.7, -71.6], "South Carolina": [33.9, -80.9],
  "South Dakota": [44.4, -100.2], Tennessee: [35.9, -86.4], Texas: [31.5, -99.3], Utah: [39.3, -111.7],
  Vermont: [44.1, -72.7], Virginia: [37.5, -78.9], Washington: [47.4, -120.4],
  "West Virginia": [38.6, -80.6], Wisconsin: [44.6, -89.9], Wyoming: [43, -107.6],
  "District of Columbia": [38.9, -77],
};

export function headquartersPosition(country: string | null, region: string | null): LatLng | null {
  const r = country === "US" && region ? US_REGION[region] : undefined;
  if (r) return { lat: r[0], lng: r[1] };
  const c = country ? COUNTRY[country] : undefined;
  return c ? { lat: c[0], lng: c[1] } : null;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Espalha as lojas de cada país em espiral, para nenhuma tapar outra. */
export function storePositions(stores: Pick<MapStore, "id" | "country">[]): Map<string, LatLng> {
  const byCountry = new Map<string, string[]>();
  for (const s of stores) {
    if (!s.country || !COUNTRY[s.country]) continue;
    const list = byCountry.get(s.country) ?? [];
    list.push(s.id);
    byCountry.set(s.country, list);
  }
  const out = new Map<string, LatLng>();
  for (const [country, ids] of byCountry) {
    const [lat, lng, spread] = COUNTRY[country]!;
    ids.sort();
    ids.forEach((id, i) => {
      const r = spread * Math.sqrt((i + 0.5) / Math.max(ids.length, 6));
      const a = i * GOLDEN_ANGLE;
      out.set(id, {
        lat: lat + r * Math.sin(a),
        lng: lng + (r * Math.cos(a)) / Math.max(0.35, Math.cos((lat * Math.PI) / 180)),
      });
    });
  }
  return out;
}

export function countryName(code: string | null): string {
  if (!code) return "Desconhecido";
  return COUNTRY_NAMES[code] ?? code;
}
