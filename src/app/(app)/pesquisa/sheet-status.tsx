"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ExternalLink, Link2, MoreHorizontal, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { SheetState } from "@/lib/research-sheet/sync";
import { cn } from "@/lib/utils";
import { linkResearchSheetAction } from "./actions";

const EVERY_MS = 60_000;

function when(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString()
    ? `às ${time}`
    : `a ${d.toLocaleDateString("pt-PT", { day: "numeric", month: "short" })}, ${time}`;
}

/** Mantém a página igual à folha enquanto está aberta e mostra quando foi lida. */
export function SheetStatus({ sheet, canLink }: { sheet: SheetState | null; canLink: boolean }) {
  const router = useRouter();
  const [live, setLive] = useState<SheetState | null>(null);
  const [checking, setChecking] = useState(false);
  const [dialog, setDialog] = useState(false);
  const shown = useRef(sheet?.version ?? null);
  const linked = sheet !== null;

  useEffect(() => {
    shown.current = sheet?.version ?? null;
  }, [sheet?.version]);

  const check = useCallback(
    async (now: boolean) => {
      try {
        const res = await fetch(`/api/research-sheet/sync${now ? "?now=1" : ""}`, { method: "POST" });
        if (!res.ok) return;
        const next = ((await res.json()) as { sheet: SheetState | null }).sheet;
        setLive(next);
        if (next && next.version !== shown.current) router.refresh();
      } catch {
        /* sem rede: tenta outra vez no próximo minuto */
      }
    },
    [router],
  );

  useEffect(() => {
    if (!linked) return;
    const tick = () => {
      if (document.visibilityState === "visible") void check(false);
    };
    tick();
    const timer = setInterval(tick, EVERY_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [check, linked]);

  if (!sheet) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        {canLink ? "Liga a tua folha do Google para encher esta página." : "Ainda não há uma folha do Google ligada."}
        {canLink && (
          <Button size="sm" onClick={() => setDialog(true)}>
            <Link2 />
            Ligar folha
          </Button>
        )}
        <LinkDialog open={dialog} onOpenChange={setDialog} />
      </div>
    );
  }

  const error = live?.error;
  return (
    <div className="flex items-center gap-1 text-xs text-muted-foreground">
      <p role="status" className={cn("min-w-0", error && "text-negative")}>
        {checking || !live
          ? "A ler a folha…"
          : error
            ? `${error}${live.checkedAt ? ` A mostrar os dados lidos ${when(live.checkedAt)}.` : ""}`
            : live.checkedAt
              ? `Igual à folha ${when(live.checkedAt)}`
              : "A ler a folha…"}
      </p>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label="Opções da folha">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem
            disabled={checking}
            onSelect={() => {
              setChecking(true);
              void check(true).finally(() => setChecking(false));
            }}
          >
            <RefreshCw />
            Atualizar agora
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={sheet.url} target="_blank" rel="noreferrer">
              <ExternalLink />
              Abrir folha
            </a>
          </DropdownMenuItem>
          {canLink && (
            <DropdownMenuItem onSelect={() => setDialog(true)}>
              <Link2 />
              Trocar folha
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <LinkDialog open={dialog} onOpenChange={setDialog} />
    </div>
  );
}

function LinkDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const res = await linkResearchSheetAction(url);
              if (res.error) return setError(res.error);
              setUrl("");
              onOpenChange(false);
              router.refresh();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>Folha do Google</DialogTitle>
            <DialogDescription>
              Tem de estar aberta a qualquer pessoa com o link (Leitor) e ter os separadores LOJAS, COLEÇÕES e PRODUTOS.
            </DialogDescription>
          </DialogHeader>
          <input
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-label="Link da folha"
            placeholder="https://docs.google.com/spreadsheets/d/…"
            className="h-10 w-full rounded-full bg-muted px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          />
          {error && <p className="text-sm text-negative">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending || !url.trim()}>
              {pending ? "A ler…" : "Ligar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
