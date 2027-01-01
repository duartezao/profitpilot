"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Clock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { QueueStatus, SearchProgress } from "@/lib/competitor-search/engine";
import { CREDITS_PER_COMPANY } from "@/lib/competitor-search/rules";
import { cn } from "@/lib/utils";

const PHASE_LABEL: Record<string, string> = {
  owner: "A descobrir a empresa",
  google: "A pesquisar no Google",
  verify: "A confirmar sites",
  ads: "A ler anúncios",
  finish: "A terminar",
};
const PARALLEL = 2;
/** Com mais do que isto em fila não se avisa loja a loja. */
const QUIET_ABOVE = 5;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Estado da fila; com a página aberta, também a faz avançar. Desligado na página pública. */
export function useSearchQueue(
  canEdit: boolean,
  onFinished: (latest: SearchProgress | null) => void,
  enabled = true,
) {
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
      if (lastDone.current !== null && newest !== lastDone.current) {
        const quiet = next.queued + next.running.length > QUIET_ABOVE;
        finished.current(quiet ? null : (next.recent[0] ?? null));
      }
      lastDone.current = newest ?? "";
    } catch {
      /* sem rede: tenta outra vez no próximo ciclo */
    }
  }, []);

  const pending = status ? status.queued + status.running.length : 0;
  const active = status ? status.ready + status.running.length > 0 : false;

  useEffect(() => {
    if (!enabled) return;
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => void refresh(), active ? 3000 : 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [active, enabled, refresh]);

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

/** Uma linha enquanto há trabalho; abre para ver o que está a ser feito. */
export function QueueBar({ status }: { status: QueueStatus }) {
  const total = status.queued + status.running.length;
  if (total === 0) return null;
  const paused = status.running.length === 0 && status.ready === 0;
  return (
    <details className="group max-w-md text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2.5" aria-live="polite">
        {paused ? (
          <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />
        )}
        <span className="min-w-0 truncate text-foreground">
          {paused ? "Em pausa" : "A verificar lojas"}
          <span className="tabular-nums text-muted-foreground">
            {` · ${total.toLocaleString("pt-PT")} por fazer`}
          </span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 pt-3">
        <p className="text-xs text-muted-foreground">
          {status.waitingReason ?? "Podes fechar a página, continua sozinho."}
        </p>
        {status.running.map((job) => (
          <Progress key={job.id} job={job} />
        ))}
      </div>
    </details>
  );
}

export function AddStoresDialog({
  open,
  onOpenChange,
  status,
  busy,
  onSearch,
  onOpenCompany,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: QueueStatus | null;
  busy: boolean;
  onSearch: (text: string) => Promise<boolean>;
  onOpenCompany: (id: string) => void;
}) {
  const [text, setText] = useState("");
  const lines = text.split(/[\r\n;]+/).filter((l) => l.trim()).length;
  const configured = status?.configured ?? true;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Adicionar lojas</DialogTitle>
          <DialogDescription>
            {configured
              ? "Links de lojas ou nomes de empresas, um por linha."
              : "Links de lojas, um por linha. A empresa de cada uma é descoberta automaticamente."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy || lines === 0) return;
            void onSearch(text).then((ok) => {
              if (!ok) return;
              setText("");
              onOpenChange(false);
            });
          }}
        >
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            aria-label="Lojas a adicionar"
            placeholder={"loja-exemplo.com\noutra-loja.de"}
            className="w-full resize-y rounded-[10px] border border-border bg-background px-3 py-2.5 text-sm"
          />
          <p className="text-xs text-muted-foreground">
            {configured
              ? `Gasta até ${Math.max(1, lines) * CREDITS_PER_COMPANY} créditos do Serper.`
              : "Não gasta créditos. Para procurar também por nome falta a chave SERPER_API_KEY."}
          </p>
          <DialogFooter>
            <Button type="submit" disabled={busy || lines === 0}>
              {busy && <Loader2 className="animate-spin" />}
              {lines > 1 ? `Adicionar ${lines}` : "Adicionar"}
            </Button>
          </DialogFooter>
        </form>
        {status && status.recent.length > 0 && (
          <div className="border-t border-border pt-4">
            <h3 className="text-xs font-medium text-muted-foreground">Últimas verificadas</h3>
            <ul className="mt-2 max-h-40 space-y-2 overflow-y-auto">
              {status.recent.map((job) => (
                <li key={job.id} className="text-xs">
                  {job.companyId ? (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenCompany(job.companyId!);
                        onOpenChange(false);
                      }}
                      className="font-medium text-foreground hover:underline"
                    >
                      {job.label}
                    </button>
                  ) : (
                    <span className="font-medium text-foreground">{job.label}</span>
                  )}
                  <span className={cn("block", job.status === "error" ? "text-negative" : "text-muted-foreground")}>
                    {job.message}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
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
