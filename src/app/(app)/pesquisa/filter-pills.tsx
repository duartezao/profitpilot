"use client";

import { ChevronDown, Search } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type FilterGroup = {
  key: string;
  name: string;
  chosen: string[];
  options: Array<{ value: string; label: string; count: number }>;
  onToggle: (value: string) => void;
  onClear: () => void;
};

/** Pesquisa e filtros numa linha só. */
export function SearchFilters({
  query,
  onQuery,
  searchLabel,
  groups,
  onReset,
}: {
  query: string;
  onQuery: (q: string) => void;
  searchLabel: string;
  groups: FilterGroup[];
  onReset: () => void;
}) {
  return (
    <div role="search" className="flex flex-col gap-2.5 xl:flex-row xl:items-center">
      <div className="relative shrink-0 xl:w-60">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          aria-label={`Procurar: ${searchLabel}`}
          placeholder={searchLabel}
          className="h-9 w-full rounded-full bg-muted pl-10 pr-4 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-accent/40"
        />
      </div>
      <div className="-mx-4 -my-1 flex gap-1.5 overflow-x-auto px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        {groups.map(({ key, ...group }) => (
          <FilterPill key={key} {...group} />
        ))}
        {groups.some((g) => g.chosen.length > 0) && (
          <button
            type="button"
            onClick={onReset}
            className="h-9 shrink-0 rounded-full px-3 text-sm text-muted-foreground hover:text-foreground"
          >
            Limpar
          </button>
        )}
      </div>
    </div>
  );
}

function FilterPill({
  name,
  chosen,
  options,
  onToggle,
  onClear,
}: Omit<FilterGroup, "key">) {
  const first = options.find((o) => o.value === chosen[0])?.label;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={first ? `${name}: ${chosen.length} escolhidos` : name}
        className={cn(
          "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/40",
          first
            ? "bg-accent font-medium text-accent-foreground"
            : "text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground",
        )}
      >
        <span className="max-w-40 truncate">{first ?? name}</span>
        {chosen.length > 1 && <span className="tabular-nums">+{chosen.length - 1}</span>}
        <ChevronDown className="h-3.5 w-3.5 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[min(22rem,var(--radix-dropdown-menu-content-available-height))] w-60 overflow-y-auto"
      >
        {options.map((o) => (
          <DropdownMenuCheckboxItem
            key={o.value}
            checked={chosen.includes(o.value)}
            // Fica aberto para se escolherem várias opções seguidas
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={() => onToggle(o.value)}
          >
            <span className="min-w-0 flex-1 truncate">{o.label}</span>
            <span className="ml-3 tabular-nums text-muted-foreground">{o.count}</span>
          </DropdownMenuCheckboxItem>
        ))}
        {options.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">Sem opções</p>
        )}
        {first && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onClear} className="text-muted-foreground">
              Limpar {name.toLowerCase()}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
