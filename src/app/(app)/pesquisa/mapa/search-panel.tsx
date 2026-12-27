"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import type { QueueStatus, SearchProgress } from "@/lib/competitor-search/engine";
import { CREDITS_PER_COMPANY } from "@/lib/competitor-search/rules";

const PHASE_LABEL: Record<string, string> = {
  owner: "A descobrir a empresa",
  google: "A pesquisar no Google",
  verify: "A confirmar sites",
  ads: "A ler anúncios",
  finish: "A terminar",
};
const PARALLEL = 2;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Estado da fila; com a página aberta, também a faz avançar. */
export function useSearchQueue(canEdit: boolean, onFinished: (latest: SearchProgress | null) => void) {
  const [status, setStatus] = useState<QueueStatus | null>(null);
  const lastDone = useRef<string | null>(null);
  const finished = useRef(onFinished);
  useEffect(() => {
    finished.current = onFinished;
  }, [onFinished]);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/competitors/status", { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as QueueStatus;
      setStatus(next);
      const newest = next.recent[0]?.id ?? null;
      if (lastDone.current !== null && newest !== lastDone.current) finished.current(next.recent[0] ?? null);
      lastDone.current = newest ?? "";
    } catch {
      /* sem rede: tenta outra vez no próximo ciclo */
    }
  }, []);

  const pending = status ? status.queued + status.running.length : 0;
  const active = status ? status.ready + status.running.length > 0 : false;

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => void refresh(), active ? 3000 : 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [active, refresh]);

  useEffect(() => {
    if (!active || !canEdit) return;
    let stopped = false;
    const worker = async () => {
      while (!stopped) {
        try {
          const res = await fetch("/api/competitors/advance", { method: "POST" });
          const { result } = (await res.json()) as { result?: string };
          if (result === "unavailable") return;
          if (result !== "worked") await wait(6000);
        } catch {
          await wait(6000);
        }
      }
    };
    for (let i = 0; i < PARALLEL; i++) void worker();
    return () => {
      stopped = true;
    };
  }, [active, canEdit]);

  return { status, refresh, pending };
}

export function SearchPanel({
  status,
  canEdit,
  busy,
  onSearch,
  onOpenCompany,
}: {
  status: QueueStatus | null;
  canEdit: boolean;
  busy: boolean;
  onSearch: (text: string) => Promise<boolean>;
  onOpenCompany: (id: string) => void;
}) {
  const [text, setText] = useState("");
  const lines = text.split(/[\r\n;]+/).filter((l) => l.trim()).length;
  const configured = status?.configured ?? true;

  async function submit() {
    if (!text.trim() || busy) return;
    if (await onSearch(text)) setText("");
  }

  return (
    <section className="rounded-lg border border-border bg-surface p-4">
      {canEdit && (
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-start"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">Nome de empresa ou link de loja</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && lines <= 1) {
                  e.preventDefault();
                  void submit();
                }
              }}
              rows={Math.min(8, Math.max(1, text.split("\n").length))}
              placeholder={configured ? "Nome da empresa ou link de uma loja" : "Link de uma loja"}
              className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={busy || lines === 0}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            {lines > 1 ? `Pesquisar ${lines}` : "Pesquisar"}
          </button>
        </form>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {!configured
          ? "Cola os links das lojas, um por linha: descubro a empresa de cada uma, sem gastar créditos. Para procurar outras lojas no Google falta a chave do Serper (SERPER_API_KEY)."
          : lines > 1
            ? `Até ${lines * CREDITS_PER_COMPANY} créditos do Serper. Lojas da mesma empresa só gastam uma vez.`
            : `Podes colar uma lista, um por linha. Cada empresa gasta ${CREDITS_PER_COMPANY} créditos do Serper e volta a ser verificada todas as semanas.`}
      </p>

      {status && (status.running.length > 0 || status.queued > 0) && (
        <div className="mt-3 space-y-2 border-t border-border pt-3" aria-live="polite">
          {status.running.map((job) => (
            <Progress key={job.id} job={job} />
          ))}
          {status.queued > 0 && (
            <p className="text-xs tabular-nums text-muted-foreground">
              {status.queued} em espera
              {status.waitingReason ? `. ${status.waitingReason}` : ". Podes fechar a página, continua sozinho."}
            </p>
          )}
        </div>
      )}

      {status && status.recent.length > 0 && (
        <details className="mt-3 border-t border-border pt-3">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            Últimas pesquisas
          </summary>
          <ul className="mt-2 space-y-1.5">
            {status.recent.map((job) => (
              <li key={job.id} className="flex flex-wrap items-baseline gap-x-2 text-xs">
                {job.companyId && job.companyName ? (
                  <button
                    type="button"
                    onClick={() => onOpenCompany(job.companyId!)}
                    className="font-medium text-foreground hover:underline"
                  >
                    {job.companyName}
                  </button>
                ) : (
                  <span className="font-medium text-foreground">{job.label}</span>
                )}
                <span className={job.status === "error" ? "text-negative" : "text-muted-foreground"}>
                  {job.message}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Progress({ job }: { job: SearchProgress }) {
  const pct = job.phase === "verify" && job.total > 0 ? Math.round((job.checked / job.total) * 100) : null;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="min-w-0 truncate font-medium text-foreground">
          {job.companyName ?? job.label}
        </span>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {PHASE_LABEL[job.phase] ?? job.phase}
          {pct !== null && ` ${job.checked}/${job.total}`}
          {job.confirmed > 0 && ` · ${job.confirmed} ${job.confirmed === 1 ? "confirmada" : "confirmadas"}`}
        </span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-500"
          style={{ width: `${pct ?? (job.phase === "ads" ? 100 : 6)}%` }}
        />
      </div>
    </div>
  );
}
