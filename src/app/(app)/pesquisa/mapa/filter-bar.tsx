"use client";

import {
  FILTER_KEYS,
  NO_CAMPAIGN,
  NO_FILTERS,
  toggleFilter,
  UNKNOWN,
  type FilterKey,
  type FilterResult,
  type Filters,
} from "@/lib/competitor-search/filters";
import { countryName } from "@/lib/competitor-search/geo";
import { facetOptions } from "@/lib/facets";
import { SearchFilters } from "../filter-pills";

const LABEL: Record<FilterKey, string> = {
  market: "País",
  niche: "Nicho",
  campaign: "Campanha",
  ads: "Anúncios",
  hq: "Sede",
  audience: "Público",
  status: "Ligação",
  state: "Estado",
};

/** Opções com ordem e nome fixos; as outras vêm dos dados, da mais comum para a menos. */
const FIXED: Partial<Record<FilterKey, Array<[string, string]>>> = {
  ads: [
    ["1", "Com anúncios"],
    ["10", "10 ou mais"],
    ["50", "50 ou mais"],
    ["0", "Sem anúncios"],
    [UNKNOWN, "Por saber"],
  ],
  status: [
    ["confirmed", "Confirmada"],
    ["probable", "Provável"],
    ["no_owner", "Sem empresa"],
    ["unchecked", "Por verificar"],
  ],
  state: [
    ["open", "Aberta"],
    ["locked", "Com password"],
    ["closed", "Fechada"],
    ["unreachable", "Não abre"],
    [UNKNOWN, "Por saber"],
  ],
};

function optionLabel(key: FilterKey, value: string): string {
  const fixed = FIXED[key]?.find(([v]) => v === value)?.[1];
  if (fixed) return fixed;
  if (value === UNKNOWN) return "Por saber";
  if (value === NO_CAMPAIGN) return "Sem campanha";
  return key === "market" || key === "hq" ? countryName(value) : value;
}

export function FilterBar({
  query,
  onQuery,
  searchLabel,
  filters,
  counts,
  onChange,
}: {
  query: string;
  searchLabel: string;
  onQuery: (q: string) => void;
  filters: Filters;
  counts: FilterResult["counts"];
  onChange: (next: Filters) => void;
}) {
  return (
    <SearchFilters
      query={query}
      onQuery={onQuery}
      searchLabel={searchLabel}
      groups={FILTER_KEYS.map((key) => ({
        key,
        name: LABEL[key],
        chosen: filters[key],
        options: facetOptions(counts[key], filters[key], (v) => optionLabel(key, v), {
          order: FIXED[key]?.map(([v]) => v),
          last: [NO_CAMPAIGN, UNKNOWN],
        }),
        onToggle: (v) => onChange(toggleFilter(filters, key, v)),
        onClear: () => onChange({ ...filters, [key]: [] }),
      }))}
      onReset={() => onChange(NO_FILTERS)}
    />
  );
}
