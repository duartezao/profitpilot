"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";
import { MeshLambertMaterial } from "three";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import { headquartersPosition, storePositions, type LatLng } from "@/lib/competitor-search/geo";
import type { MapCompany, MapStore } from "@/lib/competitor-search/map-types";

const topology = world as unknown as Topology<{ countries: GeometryCollection }>;
const LAND = feature(topology, topology.objects.countries).features.filter(
  (f) => f.id !== "010", // Antártida
);

const COLOR = {
  confirmed: "#ececec",
  probable: "#fbbf24",
  unchecked: "#8a8a8a",
  no_owner: "#6b6b6b",
} as const;

type Point = LatLng & {
  id: string;
  type: "store" | "company";
  color: string;
  radius: number;
  label: string;
};
type Arc = {
  id: string;
  companyId: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  probable: boolean;
};

/** Os nomes vêm de sites de terceiros e o globo desenha a etiqueta como HTML. */
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export default function GlobeView({
  companies,
  stores,
  selectedCompanyId,
  onSelectCompany,
  onSelectStore,
}: {
  companies: MapCompany[];
  stores: MapStore[];
  selectedCompanyId: string | null;
  onSelectCompany: (id: string) => void;
  onSelectStore: (store: MapStore) => void;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [ready, setReady] = useState(false);
  const material = useMemo(() => new MeshLambertMaterial({ color: "#232323" }), []);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Em colunas estreitas afasta a câmara para o globo caber inteiro
  const fit = size.w > 0 ? Math.max(1, (size.h / size.w) * 1.05) : 1;
  const storeRadius = stores.length > 200 ? 0.2 : 0.3;

  const { points, arcs } = useMemo(() => {
    const at = storePositions(stores);
    const hq = new Map<string, LatLng>();
    for (const c of companies) {
      const pos = headquartersPosition(c.hqCountry, c.hqRegion);
      if (pos) hq.set(c.id, pos);
    }
    const names = new Map(companies.map((c) => [c.id, c.name]));
    const arcs: Arc[] = [];
    const points: Point[] = [];
    const activeCompanies = new Set<string>();

    for (const s of stores) {
      const pos = at.get(s.id);
      if (!pos) continue;
      const mine = !selectedCompanyId || s.companyIds.includes(selectedCompanyId);
      points.push({
        ...pos,
        id: s.id,
        type: "store",
        color: mine ? COLOR[s.status] : "rgba(140,140,140,0.25)",
        radius: mine && selectedCompanyId ? 0.42 : storeRadius,
        label: [s.host, ...s.companyIds.slice(0, 2).map((id) => names.get(id) ?? "")]
          .filter(Boolean)
          .join(" · "),
      });
      for (const companyId of s.companyIds) {
        activeCompanies.add(companyId);
        const from = hq.get(companyId);
        if (!from || (selectedCompanyId && companyId !== selectedCompanyId)) continue;
        arcs.push({
          id: `${companyId}-${s.id}`,
          companyId,
          startLat: from.lat,
          startLng: from.lng,
          endLat: pos.lat,
          endLng: pos.lng,
          probable: s.status !== "confirmed",
        });
      }
    }
    for (const [id, pos] of hq) {
      if (selectedCompanyId ? id !== selectedCompanyId : !activeCompanies.has(id)) continue;
      points.push({
        ...pos,
        id,
        type: "company",
        color: "#4ade80",
        radius: 0.6,
        label: `Sede: ${names.get(id) ?? ""}`,
      });
    }
    return { points, arcs };
  }, [companies, stores, selectedCompanyId, storeRadius]);

  useEffect(() => {
    const controls = ready ? globeRef.current?.controls() : undefined;
    if (!controls) return;
    controls.autoRotate =
      !selectedCompanyId && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    controls.autoRotateSpeed = 0.35;
    const stop = () => {
      controls.autoRotate = false;
    };
    controls.addEventListener("start", stop);
    return () => controls.removeEventListener("start", stop);
  }, [ready, selectedCompanyId]);

  // Ao escolher uma empresa, virar o globo para as lojas dela
  useEffect(() => {
    if (!ready || !selectedCompanyId) return;
    const target = arcs[0]
      ? { lat: arcs[0].endLat, lng: arcs[0].endLng }
      : points.find((p) => p.id === selectedCompanyId);
    if (target) globeRef.current?.pointOfView({ lat: target.lat, lng: target.lng, altitude: 1.6 * fit }, 900);
    // Só quando muda a seleção, não a cada atualização de dados
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedCompanyId]);

  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden">
      {size.w > 0 && (
        <Globe
          ref={globeRef}
          width={size.w}
          height={size.h}
          backgroundColor="rgba(0,0,0,0)"
          globeMaterial={material}
          atmosphereColor="#a3a3a3"
          atmosphereAltitude={0.09}
          onGlobeReady={() => {
            globeRef.current?.pointOfView({ lat: 38, lng: -25, altitude: 1.65 * fit });
            setReady(true);
          }}
          polygonsData={LAND}
          polygonAltitude={0.004}
          polygonCapColor={() => "#3a3a3a"}
          polygonSideColor={() => "rgba(0,0,0,0)"}
          polygonStrokeColor={() => "#5a5a5a"}
          polygonsTransitionDuration={0}
          pointsData={points}
          pointAltitude={(p) => ((p as Point).type === "company" ? 0.012 : 0.008)}
          pointRadius={(p) => (p as Point).radius}
          pointColor={(p) => (p as Point).color}
          pointLabel={(p) =>
            `<div style="background:#2a2a2a;border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:4px 8px;font-size:12px;color:#f5f5f5">${escapeHtml((p as Point).label)}</div>`
          }
          pointsTransitionDuration={0}
          onPointClick={(p) => {
            const point = p as Point;
            if (point.type === "company") onSelectCompany(point.id);
            else {
              const store = stores.find((s) => s.id === point.id);
              if (store) onSelectStore(store);
            }
          }}
          arcsData={arcs}
          arcColor={(a: object) =>
            (a as Arc).probable
              ? ["rgba(251,191,36,0.15)", "rgba(251,191,36,0.55)"]
              : ["rgba(236,236,236,0.15)", "rgba(236,236,236,0.6)"]
          }
          arcStroke={selectedCompanyId ? 0.28 : 0.14}
          arcAltitudeAutoScale={0.35}
          arcDashLength={(a: object) => ((a as Arc).probable ? 0.04 : 1)}
          arcDashGap={(a: object) => ((a as Arc).probable ? 0.025 : 0)}
          arcsTransitionDuration={0}
        />
      )}
    </div>
  );
}
