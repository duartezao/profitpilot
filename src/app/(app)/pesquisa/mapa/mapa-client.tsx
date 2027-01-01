"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useTransition } from "react";
import { Plus, RefreshCw, Share2, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { SearchProgress } from "@/lib/competitor-search/engine";
import { applyFilters, companyMatches, FILTER_KEYS, NO_FILTERS, type Filters } from "@/lib/competitor-search/filters";
import type { MapCompany, MapData, MapStore } from "@/lib/competitor-search/map-types";
import { CREDITS_PER_COMPANY } from "@/lib/competitor-search/rules";
import type { ShareLink } from "@/lib/competitor-search/share-rules";
import { cn } from "@/lib/utils";
import { searchCompetitorsAction, syncAllCompetitorsAction, type CompetitorActionState } from "./actions";
import { CompanyDetail, DetailHeader } from "./company-detail";
import { FilterBar } from "./filter-bar";
import { headquarters, plural, totalAds, type Sort } from "./format";
import { AddStoresDialog, QueueBar, useSearchQueue } from "./search-panel";
import { ShareDialog } from "./share-dialog";
import { StoreList } from "./store-list";

const GlobeView = dynamic(() => import("./globe-view"), {
  ssr: false,
  loading: () => (
    <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
      A carregar o globo…
    </p>
  ),
});

const NO_OWNER = "no-owner";
type Row = { company: MapCompany; stores: MapStore[]; ads: number };

export function MapaClient({
  data,
  canEdit,
  share,
  shared,
}: {
  data: MapData;
  canEdit: boolean;
  /** Só para quem pode criar o link público. */
  share?: { link: ShareLink | null };
  /** Página pública: sem conta, só leitura. */
  shared?: { showOwners: boolean };
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<Sort>("stores");
  const [view, setView] = useState<"companies" | "stores">("companies");
  const [dialog, setDialog] = useState<"add" | "sync" | "share" | null>(null);
  const [notice, setNotice] = useState<CompetitorActionState | null>(null);
  const [noticeCompany, setNoticeCompany] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const onFinished = useCallback(
    (latest: SearchProgress | null) => {
      if (latest) {
        const text = `${latest.label}: ${latest.message ?? "terminada"}`;
        setNotice(latest.status === "error" ? { error: text } : { message: text });
        setNoticeCompany(latest.companyId);
      }
      router.refresh();
    },
    [router],
  );
  const { status, refresh } = useSearchQueue(canEdit, onFinished, !shared);

  const run = useCallback(
    (action: () => Promise<CompetitorActionState>) =>
      new Promise<boolean>((resolve) => {
        setNoticeCompany(null);
        startTransition(async () => {
          try {
            const res = await action();
            setNotice(res);
            resolve(!res.error);
          } catch {
            setNotice({ error: "Não foi possível concluir. Tenta outra vez." });
            resolve(false);
          }
          await refresh();
          router.refresh();
        });
      }),
    [refresh, router],
  );

  const companyNames = useMemo(() => new Map(data.companies.map((c) => [c.id, c.name])), [data.companies]);
  const hqByCompany = useMemo(() => new Map(data.companies.map((c) => [c.id, c.hqCountry])), [data.companies]);
  const q = query.trim().toLowerCase();
  const found = useMemo(
    () => new Set(q ? data.companies.filter((c) => companyMatches(c, q)).map((c) => c.id) : []),
    [data.companies, q],
  );
  const { stores, counts } = useMemo(() => {
    const matching = q
      ? data.stores.filter((s) => s.host.includes(q) || s.companyIds.some((id) => found.has(id)))
      : data.stores;
    return applyFilters(matching, filters, hqByCompany);
  }, [data.stores, hqByCompany, filters, found, q]);
  const hasFilters = FILTER_KEYS.some((k) => filters[k].length > 0);
  const filtering = Boolean(q) || hasFilters;

  const allRows = useMemo<Row[]>(() => {
    const byCompany = new Map<string, MapStore[]>();
    for (const s of stores) {
      for (const id of s.companyIds) {
        const list = byCompany.get(id);
        if (list) list.push(s);
        else byCompany.set(id, [s]);
      }
    }
    return data.companies
      .map((company) => {
        const mine = byCompany.get(company.id) ?? [];
        return { company, stores: mine, ads: totalAds(mine) };
      })
      .sort(
        (a, b) =>
          (sort === "ads" ? b.ads - a.ads : 0) ||
          (sort === "name" ? 0 : b.stores.length - a.stores.length) ||
          a.company.name.localeCompare(b.company.name, "pt"),
      );
  }, [data.companies, stores, sort]);

  // Uma empresa ainda sem lojas também se encontra pelo nome ou pelo dono
  const rows = filtering
    ? allRows.filter((r) => r.stores.length > 0 || (!hasFilters && found.has(r.company.id)))
    : allRows;
  const ownerless = stores.filter((s) => s.companyIds.length === 0);
  const selected = allRows.find((r) => r.company.id === selectedId) ?? null;
  const markets = new Set(stores.flatMap((s) => (s.country ? [s.country] : []))).size;
  const ads = totalAds(stores);
  const empty = data.stores.length === 0;

  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      <PageHeader
        title="Google Competitors"
        actions={
          (canEdit || share) && (
            <>
              {share && (
                <Button variant="ghost" onClick={() => setDialog("share")}>
                  <Share2 />
                  <span className="sr-only sm:not-sr-only">Partilhar</span>
                </Button>
              )}
              {canEdit && data.companies.length > 0 && (
                <Button variant="ghost" disabled={pending} onClick={() => setDialog("sync")}>
                  <RefreshCw />
                  <span className="sr-only sm:not-sr-only">Sincronizar</span>
                </Button>
              )}
              {canEdit && (
                <Button onClick={() => setDialog("add")}>
                  <Plus />
                  Adicionar lojas
                </Button>
              )}
            </>
          )
        }
      />

      {!empty && (
        <FilterBar
          query={query}
          onQuery={setQuery}
          searchLabel={shared && !shared.showOwners ? "Empresa ou loja" : "Empresa, dono ou loja"}
          filters={filters}
          counts={counts}
          onChange={setFilters}
        />
      )}

      {status && <QueueBar status={status} />}

      {notice && (notice.error || notice.message) && (
        <div
          role="status"
          className={cn(
            "flex items-center gap-3 rounded-[10px] px-3 py-2 text-sm",
            notice.error ? "bg-negative/10 text-negative" : "bg-muted text-foreground",
          )}
        >
          <span className="min-w-0 flex-1">{notice.error ?? notice.message}</span>
          {noticeCompany && companyNames.has(noticeCompany) && (
            <button
              type="button"
              onClick={() => setSelectedId(noticeCompany)}
              className="shrink-0 font-medium hover:underline"
            >
              Ver empresa
            </button>
          )}
          <button type="button" aria-label="Fechar" onClick={() => setNotice(null)} className="rounded-md p-1 hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid min-w-0 gap-x-8 gap-y-6 xl:h-[max(480px,calc(100dvh-14rem))] xl:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Globo" className="flex min-w-0 flex-col gap-4 xl:relative xl:block">
          <dl className="grid grid-cols-4 gap-3 xl:pointer-events-none xl:absolute xl:left-0 xl:top-2 xl:z-10 xl:grid-cols-1 xl:gap-6">
            <Stat label={rows.length === 1 ? "Empresa" : "Empresas"} value={rows.length} />
            <Stat label={stores.length === 1 ? "Loja" : "Lojas"} value={stores.length} />
            <Stat label={markets === 1 ? "País" : "Países"} value={markets} />
            <Stat label={ads === 1 ? "Anúncio" : "Anúncios"} value={ads} />
          </dl>
          <div className="relative h-[340px] sm:h-[460px] xl:absolute xl:inset-0 xl:h-auto">
            <GlobeView
              companies={data.companies}
              stores={stores}
              selectedCompanyId={selected?.company.id ?? null}
              onSelectCompany={setSelectedId}
              onSelectStore={(s) => setSelectedId(s.companyIds[0] ?? NO_OWNER)}
            />
            {stores.length === 0 && (
              <p className="pointer-events-none absolute inset-x-4 bottom-10 text-center text-sm text-muted-foreground">
                {empty ? "Ainda não há lojas. Adiciona a primeira para começar." : "Nenhuma loja com estes filtros."}
              </p>
            )}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground xl:pointer-events-none xl:absolute xl:bottom-0 xl:left-0">
            <Legend className="bg-accent" label="Confirmada" />
            <Legend className="bg-warning" label="Provável" />
            <Legend className="bg-positive" label="Sede" />
          </ul>
        </section>

        <aside aria-label="Lista" className="flex h-[560px] min-h-0 min-w-0 flex-col xl:h-auto">
          {selected ? (
            <CompanyDetail
              key={selected.company.id}
              company={selected.company}
              stores={selected.stores}
              total={data.stores.filter((s) => s.companyIds.includes(selected.company.id)).length}
              canEdit={canEdit}
              busy={pending}
              onBack={() => setSelectedId(null)}
              run={run}
            />
          ) : selectedId === NO_OWNER ? (
            <>
              <DetailHeader
                title="Lojas sem empresa"
                subtitle="O site não mostra o nome da empresa. Voltam a ser verificadas todas as semanas."
                onBack={() => setSelectedId(null)}
              />
              <StoreList stores={ownerless} />
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 px-3 pb-2">
                <div role="group" aria-label="Ver por" className="flex gap-4">
                  <Tab active={view === "companies"} onClick={() => setView("companies")}>
                    Empresas
                  </Tab>
                  <Tab active={view === "stores"} onClick={() => setView("stores")}>
                    Lojas
                  </Tab>
                </div>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as Sort)}
                  aria-label="Ordenar"
                  className="min-w-0 cursor-pointer bg-transparent py-1 text-right text-xs text-muted-foreground hover:text-foreground [&>option]:bg-popover [&>option]:text-foreground"
                >
                  <option value="stores">{view === "stores" ? "Confirmadas" : "Mais lojas"}</option>
                  <option value="ads">Mais anúncios</option>
                  <option value="name">Nome</option>
                </select>
              </div>
              {(view === "stores" ? stores.length === 0 : rows.length === 0 && ownerless.length === 0) ? (
                <p className="p-4 text-sm text-muted-foreground">
                  {filtering ? "Nada encontrado. Experimenta tirar um filtro." : "Ainda não há nada para mostrar."}
                </p>
              ) : view === "stores" ? (
                <StoreList stores={stores} sort={sort} companyNames={companyNames} onOpenCompany={setSelectedId} />
              ) : (
                <ul className="min-h-0 flex-1 overflow-y-auto pr-1">
                  {rows.map((row) => (
                    <ListRow
                      key={row.company.id}
                      title={row.company.name}
                      subtitle={[row.company.ownerName, headquarters(row.company)].filter(Boolean).join(" · ")}
                      stores={row.stores.length}
                      ads={row.ads}
                      onClick={() => setSelectedId(row.company.id)}
                    />
                  ))}
                  {ownerless.length > 0 && (
                    <ListRow
                      title="Lojas sem empresa"
                      subtitle="Nome da empresa por descobrir"
                      stores={ownerless.length}
                      ads={totalAds(ownerless)}
                      onClick={() => setSelectedId(NO_OWNER)}
                    />
                  )}
                </ul>
              )}
            </>
          )}
        </aside>
      </div>

      <AddStoresDialog
        open={dialog === "add"}
        onOpenChange={(open) => setDialog(open ? "add" : null)}
        status={status}
        busy={pending}
        onSearch={(text) => run(() => searchCompetitorsAction(text))}
        onOpenCompany={setSelectedId}
      />
      {share && (
        <ShareDialog
          open={dialog === "share"}
          onOpenChange={(open) => setDialog(open ? "share" : null)}
          initial={share.link}
        />
      )}
      <Dialog open={dialog === "sync"} onOpenChange={(open) => setDialog(open ? "sync" : null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Sincronizar tudo agora?</DialogTitle>
            <DialogDescription>
              Volta a verificar {plural(data.companies.length, "empresa", "empresas")}.{" "}
              {status?.configured === false
                ? "Não gasta créditos."
                : `Gasta até ${(data.companies.length * CREDITS_PER_COMPANY).toLocaleString("pt-PT")} créditos do Serper.`}{" "}
              Isto já acontece sozinho todas as semanas.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Cancelar
            </Button>
            <Button
              disabled={pending}
              onClick={() => {
                setDialog(null);
                void run(syncAllCompetitorsAction);
              }}
            >
              Sincronizar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Número grande sem caixa, como na dashboard. */
function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex min-w-0 flex-col-reverse">
      <dt className="truncate text-xs text-muted-foreground xl:text-[13px]">{label}</dt>
      <dd className="text-xl font-semibold leading-tight tracking-[-0.03em] tabular-nums text-foreground xl:text-3xl">
        {value.toLocaleString("pt-PT")}
      </dd>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className={cn("h-2 w-2 rounded-full", className)} aria-hidden />
      {label}
    </li>
  );
}

function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "py-1 text-base tracking-tight",
        active ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function ListRow({
  title,
  subtitle,
  stores,
  ads,
  onClick,
}: {
  title: string;
  subtitle: string;
  stores: number;
  ads: number;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left hover:bg-muted"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block text-sm text-foreground">{plural(stores, "loja", "lojas")}</span>
          {ads > 0 && (
            <span className="block text-xs text-muted-foreground">{plural(ads, "anúncio", "anúncios")}</span>
          )}
        </span>
      </button>
    </li>
  );
}
