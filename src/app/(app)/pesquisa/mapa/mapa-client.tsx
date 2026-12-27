"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useTransition } from "react";
import { ChevronLeft, ExternalLink, RefreshCw, Search, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { countryName } from "@/lib/competitor-search/geo";
import type { SearchProgress } from "@/lib/competitor-search/engine";
import type { MapCompany, MapData, MapStore } from "@/lib/competitor-search/map-types";
import { CREDITS_PER_COMPANY } from "@/lib/competitor-search/rules";
import { cn } from "@/lib/utils";
import {
  addStoresToCompanyAction,
  removeCompanyAction,
  searchCompanyAgainAction,
  searchCompetitorsAction,
  syncAllCompetitorsAction,
  type CompetitorActionState,
} from "./actions";
import { SearchPanel, useSearchQueue } from "./search-panel";

const GlobeView = dynamic(() => import("./globe-view"), {
  ssr: false,
  loading: () => (
    <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
      A carregar o globo…
    </p>
  ),
});

const STATUS: Record<MapStore["status"], { label: string; className: string }> = {
  confirmed: { label: "Confirmada", className: "text-foreground" },
  probable: { label: "Provável", className: "text-warning" },
  unchecked: { label: "Por verificar", className: "text-muted-foreground" },
  no_owner: { label: "Sem empresa", className: "text-muted-foreground" },
};
const STATE: Record<NonNullable<MapStore["state"]>, string | null> = {
  open: null,
  locked: "com password",
  closed: "fechada",
  unreachable: "não abre",
};
const NO_OWNER = "no-owner";

type StatusFilter = "all" | "confirmed" | "probable";
type Row = { company: MapCompany; stores: MapStore[] };

const date = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "short" }) : null;

export function MapaClient({ data, canEdit }: { data: MapData; canEdit: boolean }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [notice, setNotice] = useState<CompetitorActionState | null>(null);
  const [noticeCompany, setNoticeCompany] = useState<string | null>(null);
  const [confirmSync, setConfirmSync] = useState(false);
  const [pending, startTransition] = useTransition();
  const onFinished = useCallback(
    (latest: SearchProgress | null) => {
      if (latest) {
        const text = `${latest.companyName ?? latest.label}: ${latest.message ?? "terminada"}`;
        setNotice(latest.status === "error" ? { error: text } : { message: text });
        setNoticeCompany(latest.companyId);
      }
      router.refresh();
    },
    [router],
  );
  const { status, refresh } = useSearchQueue(canEdit, onFinished);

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

  const stores = useMemo(
    () => (filter === "all" ? data.stores : data.stores.filter((s) => s.status === filter)),
    [data.stores, filter],
  );
  const rows = useMemo<Row[]>(() => {
    const byCompany = new Map<string, MapStore[]>();
    for (const s of stores) {
      for (const id of s.companyIds) byCompany.set(id, [...(byCompany.get(id) ?? []), s]);
    }
    return data.companies
      .map((company) => ({ company, stores: byCompany.get(company.id) ?? [] }))
      .sort((a, b) => b.stores.length - a.stores.length || a.company.name.localeCompare(b.company.name));
  }, [data.companies, stores]);

  const q = query.trim().toLowerCase();
  const visibleRows = q
    ? rows.filter(
        (r) => r.company.name.toLowerCase().includes(q) || r.stores.some((s) => s.host.includes(q)),
      )
    : rows;
  const ownerless = stores.filter((s) => s.companyIds.length === 0);
  const selected = rows.find((r) => r.company.id === selectedId) ?? null;
  const count = (s: MapStore["status"]) => data.stores.filter((x) => x.status === s).length;
  const markets = new Set(data.stores.flatMap((s) => (s.country ? [s.country] : []))).size;
  const ads = data.stores.reduce((n, s) => n + s.activeAdCount, 0);

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <PageHeader
        title="Google Competitors"
        description="Descobre que lojas pertencem à mesma empresa."
        actions={
          canEdit && data.companies.length > 0 ? (
            confirmSync ? (
              <>
                <span className="text-xs text-muted-foreground">
                  {status?.configured === false
                    ? "Volta a verificar as lojas conhecidas, sem gastar créditos"
                    : `Gasta até ${data.companies.length * CREDITS_PER_COMPANY} créditos`}
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmSync(false)}
                  className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground hover:bg-muted"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setConfirmSync(false);
                    void run(syncAllCompetitorsAction);
                  }}
                  className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
                >
                  Sincronizar {data.companies.length} empresas
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={pending}
                onClick={() => setConfirmSync(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground hover:bg-muted disabled:opacity-60"
              >
                <RefreshCw className="h-4 w-4" />
                Sincronizar tudo
              </button>
            )
          ) : null
        }
      />

      <SearchPanel
        status={status}
        canEdit={canEdit}
        busy={pending}
        onSearch={(text) => run(() => searchCompetitorsAction(text))}
        onOpenCompany={setSelectedId}
      />

      {notice && (notice.error || notice.message) && (
        <div
          role="status"
          className={cn(
            "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs",
            notice.error
              ? "border-negative/25 bg-negative/10 text-negative"
              : "border-border bg-surface text-muted-foreground",
          )}
        >
          <span className="min-w-0 flex-1">{notice.error ?? notice.message}</span>
          {noticeCompany && data.companies.some((c) => c.id === noticeCompany) && (
            <button
              type="button"
              onClick={() => setSelectedId(noticeCompany)}
              className="shrink-0 font-medium text-foreground hover:underline"
            >
              Ver no globo
            </button>
          )}
          <button type="button" aria-label="Fechar" onClick={() => setNotice(null)} className="rounded p-0.5 hover:bg-muted">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="grid w-full min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <Legend color="#4ade80" label="Sede" />
              <Legend color="#ececec" label="Confirmada" />
              <Legend color="#fbbf24" label="Provável" />
            </ul>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Mostrar
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value as StatusFilter)}
                className="rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground"
              >
                <option value="all">Todas</option>
                <option value="confirmed">Só confirmadas</option>
                <option value="probable">Só prováveis</option>
              </select>
            </label>
          </div>
          <div className="relative h-[min(64vh,600px)] min-h-[360px]">
            <GlobeView
              companies={data.companies}
              stores={stores}
              selectedCompanyId={selected?.company.id ?? null}
              onSelectCompany={setSelectedId}
              onSelectStore={(s) => setSelectedId(s.companyIds[0] ?? NO_OWNER)}
            />
            {data.stores.length === 0 && (
              <p className="pointer-events-none absolute inset-x-0 bottom-6 text-center text-sm text-muted-foreground">
                Ainda não há lojas. Pesquisa uma empresa para começar.
              </p>
            )}
          </div>
        </section>

        <aside className="flex max-h-[720px] min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface">
          {selected ? (
            <CompanyDetail
              key={selected.company.id}
              row={selected}
              canEdit={canEdit}
              busy={pending}
              onBack={() => setSelectedId(null)}
              run={run}
            />
          ) : selectedId === NO_OWNER ? (
            <>
              <DetailHeader title="Lojas sem empresa" onBack={() => setSelectedId(null)} />
              <p className="px-4 py-3 text-xs text-muted-foreground">
                As páginas legais não mostram o nome da empresa. São reabertas todas as semanas.
              </p>
              <StoreList stores={ownerless} />
            </>
          ) : (
            <>
              <div className="border-b border-border p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label="Filtrar empresas"
                    placeholder="Filtrar por empresa ou domínio"
                    className="w-full rounded-lg border border-border bg-background py-1.5 pl-8 pr-2 text-xs"
                  />
                </div>
              </div>
              <ul className="flex-1 overflow-y-auto p-1.5">
                {visibleRows.map((row) => (
                  <li key={row.company.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(row.company.id)}
                      className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-muted"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {row.company.name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {headquarters(row.company)}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                        {row.stores.length}
                        <span className="sr-only">{row.stores.length === 1 ? " loja" : " lojas"}</span>
                      </span>
                    </button>
                  </li>
                ))}
                {ownerless.length > 0 && !q && (
                  <li>
                    <button
                      type="button"
                      onClick={() => setSelectedId(NO_OWNER)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm text-muted-foreground hover:bg-muted"
                    >
                      Lojas sem empresa
                      <span className="tabular-nums">{ownerless.length}</span>
                    </button>
                  </li>
                )}
                {visibleRows.length === 0 && (
                  <li className="p-3 text-xs text-muted-foreground">
                    {q ? "Nenhuma empresa com esse nome ou domínio." : "Ainda não há empresas."}
                  </li>
                )}
              </ul>
            </>
          )}
        </aside>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Empresas" value={data.companies.length} />
        <Stat label="Lojas confirmadas" value={count("confirmed")} />
        <Stat label="Lojas prováveis" value={count("probable")} />
        <Stat label="Mercados" value={markets} />
        <Stat label="Anúncios no Google" value={ads} />
      </dl>
    </div>
  );
}

function headquarters(c: MapCompany): string {
  if (!c.hqCountry) return "Sede desconhecida";
  const place = c.hqRegion ? `${c.hqRegion}, ${countryName(c.hqCountry)}` : countryName(c.hqCountry);
  return c.hqSource === "legal_form" ? `${place} (pela forma jurídica)` : place;
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-full" style={{ background: color }} aria-hidden />
      {label}
    </li>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse rounded-lg border border-border bg-surface p-4">
      <dt className="mt-1 text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
        {value.toLocaleString("pt-PT")}
      </dd>
    </div>
  );
}

function DetailHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-2 border-b border-border px-3 py-3">
      <button
        type="button"
        onClick={onBack}
        aria-label="Voltar à lista de empresas"
        className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <h2 className="min-w-0 flex-1 break-words text-sm font-semibold text-foreground">{title}</h2>
    </div>
  );
}

function CompanyDetail({
  row: { company, stores },
  canEdit,
  busy,
  onBack,
  run,
}: {
  row: Row;
  canEdit: boolean;
  busy: boolean;
  onBack: () => void;
  run: (action: () => Promise<CompetitorActionState>) => Promise<boolean>;
}) {
  const [hosts, setHosts] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const last = date(company.lastSearchedAt);
  const next = date(company.nextSyncAt);

  return (
    <>
      <DetailHeader title={company.name} onBack={onBack} />
      <div className="space-y-3 border-b border-border px-4 py-3">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Sede</dt>
          <dd className="text-foreground">{headquarters(company)}</dd>
          <dt className="text-muted-foreground">Pesquisada</dt>
          <dd className="text-foreground">{last ?? "Ainda não"}</dd>
          <dt className="text-muted-foreground">Próxima</dt>
          <dd className="text-foreground">{next ?? "Na próxima sincronização"}</dd>
        </dl>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => searchCompanyAgainAction(company.id))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs text-foreground hover:bg-muted disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Pesquisar de novo
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (!confirmRemove) return setConfirmRemove(true);
                void run(() => removeCompanyAction(company.id)).then((ok) => ok && onBack());
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-60",
                confirmRemove ? "border-negative/40 text-negative" : "border-border text-muted-foreground",
              )}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {confirmRemove ? "Confirmar remoção" : "Remover"}
            </button>
          </div>
        )}
      </div>

      {stores.length === 0 ? (
        <p className="flex-1 p-4 text-xs text-muted-foreground">Nenhuma loja encontrada para esta empresa.</p>
      ) : (
        <StoreList stores={stores} />
      )}

      {canEdit && (
        <form
          className="flex gap-2 border-t border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => addStoresToCompanyAction(company.id, hosts)).then((ok) => ok && setHosts(""));
          }}
        >
          <input
            value={hosts}
            onChange={(e) => setHosts(e.target.value)}
            aria-label="Adicionar lojas a esta empresa"
            placeholder="Adicionar loja (link)"
            className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs"
          />
          <button
            type="submit"
            disabled={busy || !hosts.trim()}
            className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-xs text-foreground hover:bg-muted disabled:opacity-60"
          >
            Adicionar
          </button>
        </form>
      )}
    </>
  );
}

function StoreList({ stores }: { stores: MapStore[] }) {
  const order: MapStore["status"][] = ["confirmed", "probable", "unchecked", "no_owner"];
  const sorted = [...stores].sort(
    (a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.host.localeCompare(b.host),
  );
  return (
    <ul className="flex-1 divide-y divide-border overflow-y-auto">
      {sorted.map((s) => (
        <li key={s.id}>
          <details>
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 hover:bg-muted">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-foreground">{s.host}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[s.country ? countryName(s.country) : "Mercado desconhecido", s.state && STATE[s.state]]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className={cn("shrink-0 text-xs font-medium", STATUS[s.status].className)}>
                {STATUS[s.status].label}
              </span>
            </summary>
            <div className="space-y-2 px-4 pb-3 text-xs text-muted-foreground">
              {s.niche && <p className="text-foreground">{s.niche}</p>}
              {s.reason && <p>{s.reason}</p>}
              {s.advertisers.length > 0 && <p>Anunciante: {s.advertisers.join(", ")}</p>}
              {s.notes && <p className="break-words">{s.notes}</p>}
              <p className="tabular-nums">
                {s.activeAdCount} {s.activeAdCount === 1 ? "anúncio" : "anúncios"} no Google
                {s.lastCheckedAt && ` · verificada a ${date(s.lastCheckedAt)}`}
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <Out href={`https://${s.host}`}>Abrir loja</Out>
                {s.foundOn && <Out href={s.foundOn}>Ver onde aparece o nome</Out>}
                <Out href={`https://adstransparency.google.com/?region=anywhere&domain=${encodeURIComponent(s.host)}`}>
                  Ver anúncios
                </Out>
              </div>
              {s.landingUrls.length > 0 && (
                <ul className="space-y-1">
                  {s.landingUrls.map((url) => (
                    <li key={url} className="truncate">
                      <Out href={url}>{url.replace(/^https?:\/\/(www\.)?/, "")}</Out>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  // Só http(s): estes endereços vêm de páginas de terceiros
  if (!/^https?:\/\//i.test(href)) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex max-w-full items-center gap-1 text-foreground underline-offset-2 hover:underline"
    >
      <span className="truncate">{children}</span>
      <ExternalLink className="h-3 w-3 shrink-0" />
    </a>
  );
}
