/** JSON compacto para a API OpenBot — sem nulls, números, snake_case. */

export function storeSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "store";
}

export function assignStoreSlugs(
  stores: Array<{ id: string; name: string }>,
): Map<string, string> {
  const sorted = [...stores].sort((a, b) =>
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const used = new Map<string, number>();
  const out = new Map<string, string>();
  for (const s of sorted) {
    const base = storeSlug(s.name);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    out.set(s.id, n === 1 ? base : `${base}-${n}`);
  }
  return out;
}

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function compactRow<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v == null || v === "") continue;
    out[k] = v;
  }
  return out as T;
}

export function daySpan(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return -1;
  return Math.round((b - a) / 86_400_000);
}

/** Paginação só acima de 500 linhas. */
export function paginateRows<T>(
  rows: T[],
  page: number | undefined,
  perPage: number | undefined,
): { data: T[]; page?: number; per_page?: number; total?: number } {
  if (rows.length <= 500) return { data: rows };
  const p = Math.max(1, page ?? 1);
  const pp = Math.min(500, Math.max(1, perPage ?? 100));
  const start = (p - 1) * pp;
  return {
    data: rows.slice(start, start + pp),
    page: p,
    per_page: pp,
    total: rows.length,
  };
}
