"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";
import { MeshLambertMaterial } from "three";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import type { LatLng } from "@/lib/competitor-search/geo";

const topology = world as unknown as Topology<{ countries: GeometryCollection }>;
export const LAND = feature(topology, topology.objects.countries).features.filter(
  (f) => f.id !== "010", // Antártida
);

export type GlobePoint = LatLng & { id: string; color: string; radius: number; altitude: number; label: string };
export type GlobeArc = {
  id: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  probable: boolean;
};
const NO_ARCS: GlobeArc[] = [];

/** Os nomes vêm de sites de terceiros e o globo desenha a etiqueta como HTML. */
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Globo com pontos e ligações; não sabe o que eles são. */
export function GlobeCanvas({
  points,
  arcs = NO_ARCS,
  focusKey,
  focusAt,
  onPoint,
}: {
  points: GlobePoint[];
  arcs?: GlobeArc[];
  /** O que está escolhido: para de rodar e vira-se para `focusAt`. */
  focusKey: string | null;
  focusAt: LatLng | null;
  onPoint: (id: string) => void;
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

  useEffect(() => {
    const controls = ready ? globeRef.current?.controls() : undefined;
    if (!controls) return;
    controls.autoRotate =
      !focusKey && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    controls.autoRotateSpeed = 0.35;
    const stop = () => {
      controls.autoRotate = false;
    };
    controls.addEventListener("start", stop);
    return () => controls.removeEventListener("start", stop);
  }, [ready, focusKey]);

  useEffect(() => {
    if (!ready || !focusKey || !focusAt) return;
    globeRef.current?.pointOfView({ lat: focusAt.lat, lng: focusAt.lng, altitude: 1.6 * fit }, 900);
    // Só quando muda a seleção, não a cada atualização de dados
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, focusKey]);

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
          pointAltitude={(p) => (p as GlobePoint).altitude}
          pointRadius={(p) => (p as GlobePoint).radius}
          pointColor={(p) => (p as GlobePoint).color}
          pointLabel={(p) =>
            `<div style="background:#2a2a2a;border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:4px 8px;font-size:12px;color:#f5f5f5">${escapeHtml((p as GlobePoint).label)}</div>`
          }
          pointsTransitionDuration={0}
          onPointClick={(p) => onPoint((p as GlobePoint).id)}
          arcsData={arcs}
          arcColor={(a: object) =>
            (a as GlobeArc).probable
              ? ["rgba(251,191,36,0.15)", "rgba(251,191,36,0.55)"]
              : ["rgba(236,236,236,0.15)", "rgba(236,236,236,0.6)"]
          }
          arcStroke={focusKey ? 0.28 : 0.14}
          arcAltitudeAutoScale={0.35}
          arcDashLength={(a: object) => ((a as GlobeArc).probable ? 0.04 : 1)}
          arcDashGap={(a: object) => ((a as GlobeArc).probable ? 0.025 : 0)}
          arcsTransitionDuration={0}
        />
      )}
    </div>
  );
}
