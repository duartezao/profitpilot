/** Filtros com várias opções e contagens (puro, usado no browser). */

/** Vazio = sem filtro; várias opções do mesmo filtro somam-se. */
export type Chosen<K extends string> = Record<K, string[]>;
/** Itens por opção, contando já os outros filtros escolhidos. */
export type Counts<K extends string> = Record<K, Map<string, number>>;

export function facetFilter<T, K extends string>(
  items: T[],
  keys: readonly K[],
  chosen: Chosen<K>,
  valuesOf: (item: T) => Record<K, string[]>,
): { items: T[]; counts: Counts<K> } {
  const counts = Object.fromEntries(keys.map((k) => [k, new Map()])) as Counts<K>;
  const out: T[] = [];
  for (const item of items) {
    const values = valuesOf(item);
    const failed = keys.filter((k) => chosen[k].length > 0 && !chosen[k].some((v) => values[k].includes(v)));
    if (failed.length === 0) out.push(item);
    for (const k of keys) {
      if (failed.some((f) => f !== k)) continue;
      for (const v of values[k]) counts[k].set(v, (counts[k].get(v) ?? 0) + 1);
    }
  }
  return { items: out, counts };
}

/** Põe ou tira uma opção. `single`: escolher outra troca, em vez de somar. */
export function toggleChoice<K extends string>(chosen: Chosen<K>, key: K, value: string, single = false): Chosen<K> {
  const now = chosen[key];
  const next = now.includes(value) ? now.filter((v) => v !== value) : single ? [value] : [...now, value];
  return { ...chosen, [key]: next };
}

/** Opções pela ordem dada (se houver) ou da mais comum para a menos; `last` fica no fim. */
export function facetOptions(
  counts: Map<string, number>,
  chosen: string[],
  label: (value: string) => string,
  { order, last = [] }: { order?: string[]; last?: string[] } = {},
): Array<{ value: string; label: string; count: number }> {
  const list = order
    ? order.filter((v) => counts.has(v))
    : [...counts.keys()].sort(
        (a, b) =>
          last.indexOf(a) - last.indexOf(b) ||
          counts.get(b)! - counts.get(a)! ||
          label(a).localeCompare(label(b), "pt"),
      );
  // O que está escolhido nunca desaparece da lista
  return [...chosen.filter((v) => !list.includes(v)), ...list].map((value) => ({
    value,
    label: label(value),
    count: counts.get(value) ?? 0,
  }));
}
