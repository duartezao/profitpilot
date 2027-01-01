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
  AL: [41.1, 20, 0.6], BA: [44.2, 17.8, 0.8], BD: [24, 90, 1.2], CO: [4, -73, 3], EG: [26.5, 30, 3],
  KE: [0.5, 38, 2], KW: [29.3, 47.6, 0.4], MA: [32, -6.5, 2], MK: [41.6, 21.7, 0.5], NG: [9.5, 8, 2.5],
  PE: [-10, -75.5, 3], PK: [30, 69.5, 3], QA: [25.3, 51.2, 0.4], RU: [56, 40, 5], TW: [23.7, 121, 0.8],
};

/** Número ISO de cada país, que é como o desenho do globo os identifica (HK, MT e SG não vêm desenhados). */
const SHAPE_ID: Record<string, string> = {
  AE: "784", AL: "008", AR: "032", AT: "040", AU: "036", BA: "070", BD: "050", BE: "056", BG: "100", BR: "076",
  CA: "124", CH: "756", CL: "152", CN: "156", CO: "170", CY: "196", CZ: "203", DE: "276", DK: "208", EE: "233",
  EG: "818", ES: "724", FI: "246", FR: "250", GB: "826", GR: "300", HR: "191", HU: "348", ID: "360", IE: "372",
  IL: "376", IN: "356", IS: "352", IT: "380", JP: "392", KE: "404", KR: "410", KW: "414", LT: "440", LU: "442",
  LV: "428", MA: "504", MK: "807", MX: "484", MY: "458", NG: "566", NL: "528", NO: "578", NZ: "554", PE: "604",
  PH: "608", PK: "586", PL: "616", PT: "620", QA: "634", RO: "642", RS: "688", RU: "643", SA: "682", SE: "752",
  SI: "705", SK: "703", TH: "764", TR: "792", TW: "158", UA: "804", US: "840", VN: "704", ZA: "710",
};

/** Contorno de um país no globo (GeoJSON: [lng, lat]). */
export type CountryShape = {
  id?: string | number;
  geometry: { type: string; coordinates?: unknown };
};
type Ring = number[][];

function ringsOf(shape: CountryShape | undefined): Ring[] {
  const c = shape?.geometry.coordinates;
  if (shape?.geometry.type === "Polygon") return c as Ring[];
  return shape?.geometry.type === "MultiPolygon" ? (c as Ring[][]).flat() : [];
}

/** Par/ímpar sobre todos os contornos: buracos e ilhas ficam certos. */
function inside(rings: Ring[], { lat, lng }: LatLng): boolean {
  let odd = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[i] as [number, number];
      const [x2, y2] = ring[j] as [number, number];
      if (y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) odd = !odd;
    }
  }
  return odd;
}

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

/** Até onde a espiral procura terra, em vezes o raio do país. */
const REACH = 4;

/** `n` pontos em espiral à volta do centro, todos dentro do contorno (se o houver). */
function spread(country: string, rings: Ring[], n: number): LatLng[] {
  const [lat, lng, radius] = COUNTRY[country]!;
  let best: LatLng[] = [];
  // País estreito: se não couberem todos, tenta outra vez com os pontos mais juntos
  for (let scale = 1; scale > 0.05 && best.length < n; scale *= 0.7) {
    const found: LatLng[] = [];
    for (let i = 0; found.length < n; i++) {
      const r = radius * scale * Math.sqrt((i + 0.5) / Math.max(n, 6));
      if (r > radius * REACH) break;
      const a = i * GOLDEN_ANGLE;
      const p = {
        lat: lat + r * Math.sin(a),
        lng: lng + (r * Math.cos(a)) / Math.max(0.35, Math.cos((lat * Math.PI) / 180)),
      };
      if (rings.length === 0 || inside(rings, p)) found.push(p);
    }
    if (found.length > best.length) best = found;
  }
  return best;
}

/** Espalha as lojas de cada país em espiral, sem caírem no mar nem no país do lado. */
export function storePositions(
  stores: Pick<MapStore, "id" | "country">[],
  shapes: CountryShape[],
): Map<string, LatLng> {
  const byCountry = new Map<string, string[]>();
  for (const s of stores) {
    if (!s.country || !COUNTRY[s.country]) continue;
    const list = byCountry.get(s.country) ?? [];
    list.push(s.id);
    byCountry.set(s.country, list);
  }
  const out = new Map<string, LatLng>();
  for (const [country, ids] of byCountry) {
    const shapeId = SHAPE_ID[country];
    const shape = shapeId ? shapes.find((f) => f.id === shapeId) : undefined;
    const at = spread(country, ringsOf(shape), ids.length);
    ids.sort();
    ids.forEach((id, i) => {
      const p = at[i % at.length];
      if (p) out.set(id, p);
    });
  }
  return out;
}

export function countryName(code: string | null): string {
  if (!code) return "Desconhecido";
  return COUNTRY_NAMES[code] ?? code;
}
