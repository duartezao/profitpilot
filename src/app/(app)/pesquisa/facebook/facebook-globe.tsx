"use client";

import { useMemo } from "react";
import { storePositions } from "@/lib/competitor-search/geo";
import type { FbStore, FbTone } from "@/lib/research-sheet/view";
import { GlobeCanvas, LAND, type GlobePoint } from "../mapa/globe-canvas";

const COLOR: Record<FbTone, string> = {
  winning: "#4ade80",
  active: "#ececec",
  watch: "#fbbf24",
  off: "#6b6b6b",
};

export default function FacebookGlobe({
  stores,
  selected,
  onSelect,
}: {
  stores: FbStore[];
  selected: string | null;
  onSelect: (host: string) => void;
}) {
  const points = useMemo<GlobePoint[]>(() => {
    const at = storePositions(stores.map((s) => ({ id: s.host, country: s.countries[0] ?? null })), LAND);
    return stores.flatMap((s) => {
      const pos = at.get(s.host);
      if (!pos) return [];
      const mine = !selected || s.host === selected;
      return {
        ...pos,
        id: s.host,
        altitude: 0.008,
        color: mine ? COLOR[s.tone] : "rgba(140,140,140,0.25)",
        radius: selected && mine ? 0.6 : stores.length > 200 ? 0.2 : 0.3,
        label: [s.name, s.host].filter(Boolean).join(" · "),
      };
    });
  }, [stores, selected]);
  const target = points.find((p) => p.id === selected) ?? null;
  return <GlobeCanvas points={points} focusKey={target && selected} focusAt={target} onPoint={onSelect} />;
}
