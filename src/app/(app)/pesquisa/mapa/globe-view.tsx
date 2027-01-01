"use client";

import { useMemo } from "react";
import { headquartersPosition, storePositions, type LatLng } from "@/lib/competitor-search/geo";
import type { MapCompany, MapStore } from "@/lib/competitor-search/map-types";
import { GlobeCanvas, LAND, type GlobeArc, type GlobePoint } from "./globe-canvas";

const COLOR = {
  confirmed: "#ececec",
  probable: "#fbbf24",
  unchecked: "#8a8a8a",
  no_owner: "#6b6b6b",
} as const;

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
  const storeRadius = stores.length > 200 ? 0.2 : 0.3;

  const { points, arcs } = useMemo(() => {
    const at = storePositions(stores, LAND);
    const hq = new Map<string, LatLng>();
    for (const c of companies) {
      const pos = headquartersPosition(c.hqCountry, c.hqRegion);
      if (pos) hq.set(c.id, pos);
    }
    const names = new Map(companies.map((c) => [c.id, c.name]));
    const arcs: GlobeArc[] = [];
    const points: GlobePoint[] = [];
    const activeCompanies = new Set<string>();

    for (const s of stores) {
      const pos = at.get(s.id);
      if (!pos) continue;
      const mine = !selectedCompanyId || s.companyIds.includes(selectedCompanyId);
      points.push({
        ...pos,
        id: s.id,
        altitude: 0.008,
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
        altitude: 0.012,
        color: "#4ade80",
        radius: 0.6,
        label: `Sede: ${names.get(id) ?? ""}`,
      });
    }
    return { points, arcs };
  }, [companies, stores, selectedCompanyId, storeRadius]);

  const target = arcs[0]
    ? { lat: arcs[0].endLat, lng: arcs[0].endLng }
    : (points.find((p) => p.id === selectedCompanyId) ?? null);
  return (
    <GlobeCanvas
      points={points}
      arcs={arcs}
      focusKey={selectedCompanyId}
      focusAt={target}
      onPoint={(id) => {
        const store = stores.find((s) => s.id === id);
        if (store) onSelectStore(store);
        else onSelectCompany(id);
      }}
    />
  );
}
