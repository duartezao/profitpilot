import "server-only";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { assignStoreSlugs } from "@/lib/openbot-format";
import { timingSafeStringEqual } from "@/lib/timing-safe";
import { Store } from "@/models/Store";
import { Workspace } from "@/models/Workspace";

/**
 * API v1 (OpenBot) — leitura com Bearer token fixo.
 *
 * Env:
 *  - OPENBOT_API_TOKEN     token fixo (obrigatório)
 *  - OPENBOT_WORKSPACE_ID  workspace a expor (opcional se só existir um)
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type ApiContext = {
  workspaceId: mongoose.Types.ObjectId;
  baseCurrency: string;
  /** Todas as lojas não apagadas (inclui arquivadas — histórico). */
  stores: Array<{
    id: string;
    oid: mongoose.Types.ObjectId;
    slug: string;
    currency: string;
    ianaTimezone: string | null;
  }>;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function apiErrorResponse(e: unknown): NextResponse {
  if (e instanceof ApiError) return json({ error: e.message }, e.status);
  console.error("[api/v1]", e);
  return json({ error: "internal_error" }, 500);
}

function checkToken(request: Request): void {
  const secret = process.env.OPENBOT_API_TOKEN?.trim();
  if (!secret) throw new ApiError(503, "api_disabled");
  const auth = request.headers.get("authorization") ?? "";
  const provided = auth.replace(/^Bearer\s+/i, "").trim();
  if (!provided || !timingSafeStringEqual(provided, secret)) {
    throw new ApiError(401, "unauthorized");
  }
}

async function resolveWorkspace() {
  const envId = process.env.OPENBOT_WORKSPACE_ID?.trim();
  if (envId) {
    if (!mongoose.isValidObjectId(envId)) {
      throw new ApiError(500, "invalid_workspace_config");
    }
    const ws = await Workspace.findById(envId).select("baseCurrency").lean();
    if (!ws) throw new ApiError(500, "workspace_not_found");
    return ws;
  }
  const all = await Workspace.find().select("baseCurrency").limit(2).lean();
  if (all.length !== 1) throw new ApiError(500, "set_OPENBOT_WORKSPACE_ID");
  return all[0];
}

/** Autentica e carrega o contexto (workspace + lojas com slug). */
export async function openbotContext(request: Request): Promise<ApiContext> {
  checkToken(request);
  await connectToDatabase();
  const ws = await resolveWorkspace();
  const rows = await Store.find({ workspaceId: ws._id, deletedAt: null })
    .select("name currency ianaTimezone")
    .lean();
  const slugs = assignStoreSlugs(
    rows.map((r) => ({ id: String(r._id), name: r.name })),
  );
  return {
    workspaceId: ws._id,
    baseCurrency: (ws.baseCurrency ?? "EUR").toUpperCase(),
    stores: rows.map((r) => ({
      id: String(r._id),
      oid: r._id,
      slug: slugs.get(String(r._id))!,
      currency: (r.currency ?? "EUR").toUpperCase(),
      ianaTimezone: r.ianaTimezone ?? null,
    })),
  };
}

function validDate(v: string): boolean {
  if (!DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function requireDate(params: URLSearchParams, name: string): string {
  const v = params.get(name)?.trim() ?? "";
  if (!validDate(v)) throw new ApiError(400, `${name}_must_be_YYYY-MM-DD`);
  return v;
}

/** from/to obrigatórios, to >= from, máx. `maxDays` dias. */
export function requireRange(
  params: URLSearchParams,
  maxDays = 366,
): { from: string; to: string } {
  const from = requireDate(params, "from");
  const to = requireDate(params, "to");
  if (to < from) throw new ApiError(400, "to_before_from");
  const span =
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
    86_400_000;
  if (span + 1 > maxDays) throw new ApiError(400, `max_${maxDays}_days`);
  return { from, to };
}

export function requireMonth(params: URLSearchParams): string {
  const v = params.get("month")?.trim() ?? "";
  const m = Number(v.slice(5, 7));
  if (!MONTH_RE.test(v) || m < 1 || m > 12) {
    throw new ApiError(400, "month_must_be_YYYY-MM");
  }
  return v;
}

/** `?store=slug` (ou id) → lojas filtradas; sem param = todas. */
export function filterStores(
  ctx: ApiContext,
  params: URLSearchParams,
  required = false,
): ApiContext["stores"] {
  const q = params.get("store")?.trim().toLowerCase();
  if (!q) {
    if (required) throw new ApiError(400, "store_required");
    return ctx.stores;
  }
  const hit = ctx.stores.filter((s) => s.slug === q || s.id === q);
  if (!hit.length) throw new ApiError(404, "store_not_found");
  return hit;
}

export function pageParams(params: URLSearchParams): {
  page?: number;
  perPage?: number;
} {
  const num = (k: string) => {
    const n = Number(params.get(k));
    return Number.isInteger(n) && n > 0 ? n : undefined;
  };
  return { page: num("page"), perPage: num("per_page") };
}
