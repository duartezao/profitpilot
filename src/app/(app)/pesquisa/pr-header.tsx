"use client";

import Link, { useLinkStatus } from "next/link";
import { useState, type ReactNode } from "react";
import { Share2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import type { ShareLink } from "@/lib/competitor-search/share-rules";
import { cn } from "@/lib/utils";
import { ShareDialog } from "./share-dialog";

/** Os três ecrãs da Pesquisa PR, dentro da app ou no link público. */
export function prRoutes(shareSlug?: string) {
  return shareSlug
    ? { list: `/partilha/${shareSlug}`, facebook: `/partilha/${shareSlug}/facebook`, google: `/partilha/${shareSlug}/google` }
    : { list: "/pesquisa", facebook: "/pesquisa/facebook", google: "/pesquisa/mapa" };
}

/** Quem abriu a página: membro da app, ou alguém com o link público. */
export type PrAccess = {
  /** Só para quem pode criar o link público. */
  share?: { link: ShareLink | null };
  /** Página pública: sem conta, só leitura. */
  shared?: { slug: string; showOwners: boolean };
};

export function PrHeader({
  active,
  share,
  shared,
  segment,
  status,
  actions,
}: PrAccess & {
  active: "list" | "facebook" | "google";
  /** Na lista: troca entre lojas e PR. No globo é sempre Facebook / Google. */
  segment?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
}) {
  const [dialog, setDialog] = useState(false);
  const routes = prRoutes(shared?.slug);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Pesquisa PR"
        actions={
          (share || actions) && (
            <>
              {share && (
                <Button variant="ghost" onClick={() => setDialog(true)}>
                  <Share2 />
                  <span className="sr-only sm:not-sr-only">Partilhar</span>
                </Button>
              )}
              {actions}
            </>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <nav aria-label="Vista" className="flex gap-4">
          <ViewLink href={routes.list} active={active === "list"}>
            Lista
          </ViewLink>
          <ViewLink href={routes.facebook} active={active !== "list"}>
            Globo
          </ViewLink>
        </nav>
        {active === "list" ? (
          segment
        ) : (
          <nav aria-label="Globo" className={SEGMENT}>
            <Link href={routes.facebook} aria-current={active === "facebook" ? "page" : undefined} className={segmentItem(active === "facebook")}>
              <Pending>Facebook</Pending>
            </Link>
            <Link href={routes.google} aria-current={active === "google" ? "page" : undefined} className={segmentItem(active === "google")}>
              <Pending>Google</Pending>
            </Link>
          </nav>
        )}
        {status && <div className="min-w-0 sm:ml-auto">{status}</div>}
      </div>
      {share && <ShareDialog open={dialog} onOpenChange={setDialog} initial={share.link} />}
    </div>
  );
}

const SEGMENT = "flex rounded-full bg-muted p-1";
const segmentItem = (active: boolean) =>
  cn(
    "rounded-full px-3.5 py-1 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/40",
    active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:text-foreground",
  );

/** Troca entre duas ou mais listas na mesma página. */
export function Segment<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className={SEGMENT}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={segmentItem(o.value === value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ViewLink({ href, active, children }: { href: string; active: boolean; children: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "py-1 text-lg tracking-tight",
        active ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
      )}
    >
      <Pending>{children}</Pending>
    </Link>
  );
}

/** Mostra logo que o clique contou enquanto a outra página carrega. */
function Pending({ children }: { children: string }) {
  const { pending } = useLinkStatus();
  return <span className={cn(pending && "animate-pulse")}>{children}</span>;
}
