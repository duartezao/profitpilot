"use client";

import { useState, useTransition } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ShareLink } from "@/lib/competitor-search/share-rules";
import { createShareAction, deleteShareAction, setShareOwnersAction, type ShareActionState } from "./mapa/actions";

export function ShareDialog({
  open,
  onOpenChange,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: ShareLink | null;
}) {
  const [share, setShare] = useState(initial);
  const [name, setName] = useState("");
  const [showOwners, setShowOwners] = useState(initial?.showOwners ?? false);
  const [copied, setCopied] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<ShareActionState>) =>
    startTransition(async () => {
      setError(null);
      try {
        const res = await action();
        if ("error" in res) {
          setError(res.error);
          setShowOwners(share?.showOwners ?? showOwners);
          return;
        }
        setShare(res.share);
        setShowOwners(res.share?.showOwners ?? false);
        setConfirmOff(false);
        setCopied(false);
      } catch {
        setError("Não foi possível concluir. Tenta outra vez.");
        setShowOwners(share?.showOwners ?? showOwners);
      }
    });

  const url = share && open ? `${window.location.origin}/partilha/${share.slug}` : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Não deu para copiar. Seleciona o link e copia à mão.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Partilhar</DialogTitle>
          <DialogDescription>
            Quem tiver o link vê a lista e os globos do Google e do Facebook, com coleções e produtos, sem precisar de
            conta. Não vê notas nem para que loja tua é cada coleção, e não consegue alterar nada.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!share && !pending) run(() => createShareAction(name, showOwners));
          }}
        >
          {share ? (
            <div className="flex gap-2">
              <Input readOnly value={url} aria-label="Link de partilha" onFocus={(e) => e.target.select()} />
              <Button type="button" className="shrink-0" onClick={() => void copy()}>
                {copied ? <Check /> : <Copy />}
                {copied ? "Copiado" : "Copiar"}
              </Button>
            </div>
          ) : (
            <label className="block space-y-1.5 text-sm text-foreground">
              <span>Nome no link (opcional)</span>
              <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="competitors" />
            </label>
          )}

          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-foreground">
            <input
              type="checkbox"
              checked={showOwners}
              disabled={pending}
              onChange={(e) => {
                const next = e.target.checked;
                setShowOwners(next);
                if (share) run(() => setShareOwnersAction(next));
              }}
              className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
            />
            <span>
              Mostrar donos e anunciantes
              <span className="block text-xs text-muted-foreground">
                São nomes de pessoas. Sem isto, só aparecem empresas e lojas.
              </span>
            </span>
          </label>

          {error && (
            <p role="alert" className="text-sm text-negative">
              {error}
            </p>
          )}

          {!share ? (
            <Button type="submit" disabled={pending} className="w-full">
              {pending && <Loader2 className="animate-spin" />}
              Criar link
            </Button>
          ) : confirmOff ? (
            <div className="space-y-3 rounded-[14px] bg-muted p-4">
              <p className="text-sm text-foreground">
                O link deixa de abrir para toda a gente. Para voltar a partilhar crias outro.
              </p>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => setConfirmOff(false)}>
                  Cancelar
                </Button>
                <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => run(deleteShareAction)}>
                  Desligar
                </Button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmOff(true)} className="text-sm text-negative hover:underline">
              Desligar link
            </button>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
