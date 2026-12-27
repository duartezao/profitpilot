"use client";

import { ChevronLeft, MoreHorizontal, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MapCompany, MapStore } from "@/lib/competitor-search/map-types";
import {
  addStoresToCompanyAction,
  removeCompanyAction,
  searchCompanyAgainAction,
  type CompetitorActionState,
} from "./actions";
import { headquarters, plural, shortDate, totalAds } from "./format";
import { StoreList } from "./store-list";

export function DetailHeader({
  title,
  subtitle,
  onBack,
  menu,
}: {
  title: string;
  subtitle: ReactNode;
  onBack: () => void;
  menu?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-1.5 border-b border-border px-3 py-3.5">
      <button
        type="button"
        onClick={onBack}
        aria-label="Voltar à lista"
        className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-base font-semibold leading-7 text-foreground">{title}</h2>
        <div className="text-xs leading-relaxed text-muted-foreground">{subtitle}</div>
      </div>
      {menu}
    </div>
  );
}

export function CompanyDetail({
  company,
  stores,
  total,
  canEdit,
  busy,
  onBack,
  run,
}: {
  company: MapCompany;
  /** Lojas que passam nos filtros. */
  stores: MapStore[];
  /** Todas as lojas da empresa. */
  total: number;
  canEdit: boolean;
  busy: boolean;
  onBack: () => void;
  run: (action: () => Promise<CompetitorActionState>) => Promise<boolean>;
}) {
  const [hosts, setHosts] = useState("");
  const [mode, setMode] = useState<"add" | "remove" | null>(null);
  const ads = totalAds(stores);
  const next = shortDate(company.nextSyncAt);

  return (
    <>
      <DetailHeader
        title={company.name}
        onBack={onBack}
        subtitle={
          <>
            <p>
              Sede: {headquarters(company)}
              {company.hqSource === "legal_form" && " (pela forma jurídica)"}
            </p>
            <p className="tabular-nums">
              {stores.length < total && `${stores.length} de `}
              {plural(total, "loja", "lojas")}
              {ads > 0 && ` · ${plural(ads, "anúncio", "anúncios")}`}
              {next && ` · volta a verificar a ${next}`}
            </p>
          </>
        }
        menu={
          canEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Opções da empresa">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={busy} onSelect={() => void run(() => searchCompanyAgainAction(company.id))}>
                  <RefreshCw />
                  Verificar agora
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setMode("add")}>
                  <Plus />
                  Adicionar loja
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setMode("remove")} className="text-negative">
                  <Trash2 />
                  Remover empresa
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        }
      />
      {mode === "remove" && (
        <div className="space-y-3 border-b border-border p-4">
          <p className="text-sm text-foreground">Remover esta empresa do mapa?</p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setMode(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => void run(() => removeCompanyAction(company.id)).then((ok) => ok && onBack())}
            >
              Remover
            </Button>
          </div>
        </div>
      )}
      {mode === "add" && (
        <form
          className="flex gap-2 border-b border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => addStoresToCompanyAction(company.id, hosts)).then((ok) => {
              if (!ok) return;
              setHosts("");
              setMode(null);
            });
          }}
        >
          <input
            autoFocus
            value={hosts}
            onChange={(e) => setHosts(e.target.value)}
            aria-label="Link da loja a juntar"
            placeholder="Link da loja"
            className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-xs"
          />
          <Button size="sm" type="submit" disabled={busy || !hosts.trim()}>
            Adicionar
          </Button>
        </form>
      )}
      {stores.length === 0 ? (
        <p className="flex-1 p-4 text-sm text-muted-foreground">{total > 0 ? "Nenhuma loja desta empresa com estes filtros." : "Esta empresa ainda não tem lojas."}</p>
      ) : (
        <StoreList stores={stores} />
      )}
    </>
  );
}
