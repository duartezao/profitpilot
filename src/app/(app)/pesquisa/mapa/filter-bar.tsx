"use client";

import { Search, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import {
  FILTER_KEYS,
  NO_FILTERS,
  UNKNOWN,
  type FilterKey,
  type FilterResult,
  type Filters,
} from "@/lib/competitor-search/filters";
import { countryName } from "@/lib/competitor-search/geo";
import { cn } from "@/lib/utils";

const LABEL: Record<FilterKey, string> = {
  market: "País",
  niche: "Nicho",
  ads: "Anúncios",
  audience: "Público",
  hq: "Sede",
  status: "Ligação",
  state: "Estado da loja",
};
/** Sempre à vista no computador; os outros abrem em «Mais filtros». */
const MAIN: FilterKey[] = ["market", "niche", "ads"];
const MORE: FilterKey[] = ["audience", "hq", "status", "state"];
const ALL = "all";

/** Opções com ordem e nome fixos; as outras vêm dos dados, da mais comum para a menos. */
const FIXED: Partial<Record<FilterKey, Array<[string, string]>>> = {
  ads: [
    ["1", "Com anúncios"],
    ["10", "10 ou mais anúncios"],
    ["50", "50 ou mais anúncios"],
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
  return key === "market" || key === "hq" ? countryName(value) : value;
}

type Counts = FilterResult["counts"];

function options(key: FilterKey, counts: Counts, chosen: string): string[] {
  const present = counts[key];
  const list = FIXED[key]
    ? FIXED[key].map(([v]) => v).filter((v) => present.has(v))
    : [...present.keys()].sort(
        (a, b) =>
          Number(a === UNKNOWN) - Number(b === UNKNOWN) ||
          present.get(b)! - present.get(a)! ||
          optionLabel(key, a).localeCompare(optionLabel(key, b), "pt"),
      );
  // A opção escolhida nunca desaparece da lista
  return chosen && !list.includes(chosen) ? [chosen, ...list] : list;
}

export function FilterBar({
  query,
  onQuery,
  filters,
  counts,
  onChange,
}: {
  query: string;
  onQuery: (q: string) => void;
  filters: Filters;
  counts: Counts;
  onChange: (next: Filters) => void;
}) {
  const [open, setOpen] = useState(false);
  const active = FILTER_KEYS.filter((k) => filters[k]).length;
  const activeMore = MORE.filter((k) => filters[k]).length;
  const pick = (key: FilterKey, className?: string) => (
    <FilterSelect
      key={key}
      name={LABEL[key]}
      value={filters[key]}
      valueLabel={filters[key] && optionLabel(key, filters[key])}
      options={options(key, counts, filters[key]).map((v) => ({
        value: v,
        label: optionLabel(key, v),
        count: counts[key].get(v) ?? 0,
      }))}
      onChange={(v) => onChange({ ...filters, [key]: v })}
      className={className}
    />
  );

  return (
    <div role="search" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            aria-label="Procurar empresa ou loja"
            placeholder="Procurar empresa ou loja"
            className="h-10 w-full rounded-[10px] border border-border bg-popover pl-9 pr-3 text-sm"
          />
        </div>
        {MAIN.map((key) => pick(key, "hidden w-40 md:flex"))}
        <Button
          variant="outline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="shrink-0 border border-border px-3"
        >
          <SlidersHorizontal />
          <span className="hidden md:inline">Mais</span>
          <span className="md:hidden">Filtros</span>
          {active > 0 && (
            <span className="tabular-nums text-muted-foreground">
              <span className="md:hidden">{active}</span>
              <span className="hidden md:inline">{activeMore || ""}</span>
            </span>
          )}
        </Button>
        {active > 0 && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Limpar filtros"
            title="Limpar filtros"
            onClick={() => onChange(NO_FILTERS)}
            className="shrink-0 text-muted-foreground"
          >
            <X />
          </Button>
        )}
      </div>
      {open && (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {MAIN.map((key) => pick(key, "md:hidden"))}
          {MORE.map((key) => pick(key))}
        </div>
      )}
      {/* Só os filtros que não estão à vista noutro sítio */}
      {!open && active > 0 && (
        <ul className={cn("flex flex-wrap items-center gap-1.5", activeMore === 0 && "md:hidden")}>
          {FILTER_KEYS.filter((k) => filters[k]).map((k) => (
            <li key={k} className={MAIN.includes(k) ? "md:hidden" : undefined}>
              <button
                type="button"
                onClick={() => onChange({ ...filters, [k]: "" })}
                aria-label={`Tirar filtro ${LABEL[k]}: ${optionLabel(k, filters[k])}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs text-foreground hover:bg-white/15"
              >
                <span className="text-muted-foreground">{LABEL[k]}</span>
                {optionLabel(k, filters[k])}
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FilterSelect({
  name,
  value,
  valueLabel,
  options,
  onChange,
  className,
}: {
  name: string;
  value: string;
  valueLabel: string;
  options: Array<{ value: string; label: string; count: number }>;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? "" : v)}>
      <SelectTrigger
        aria-label={`${name}: ${valueLabel || "todos"}`}
        className={cn("h-10 min-w-0 gap-2 rounded-[10px] bg-popover", value && "border-foreground/50", className)}
      >
        <span className={cn("truncate", !value && "text-muted-foreground")}>{valueLabel || name}</span>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Todos</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label} <span className="ml-1 tabular-nums text-muted-foreground">{o.count}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
