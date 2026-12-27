import "server-only";
import { Pace, retryAfterMs, sleep } from "@/lib/competitor-search/pace";
import type { SearchHit } from "@/lib/competitor-search/rules";

/** Chave em falta/inválida ou sem créditos: repetir já não adianta. */
export class SerperUnavailableError extends Error {}

/** O Serper continua a pedir calma: a pesquisa volta à fila sem contar como erro. */
export class SerperBusyError extends Error {}

/** Até 4 pesquisas por segundo, abaixo do limite das contas grátis. */
const pace = new Pace(250, 2000);
const MAX_TRIES = 4;
const MAX_RETRY_WAIT_MS = 10_000;

export function hasSerperKey(): boolean {
  return Boolean(process.env.SERPER_API_KEY?.trim());
}

/** Uma pesquisa no Google via Serper (10 resultados = 1 crédito). */
export async function serperSearch(q: string): Promise<{ hits: SearchHit[]; credits: number }> {
  const key = process.env.SERPER_API_KEY?.trim();
  if (!key) throw new SerperUnavailableError("Falta a variável SERPER_API_KEY.");

  let res: Response;
  for (let attempt = 1; ; attempt++) {
    await pace.wait();
    res = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: { "X-API-KEY": key, "Content-Type": "application/json" },
      body: JSON.stringify({ q, num: 10 }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status !== 429) break;
    pace.slower();
    const wait = retryAfterMs(res.headers.get("retry-after")) ?? 1000 * 2 ** (attempt - 1);
    if (attempt === MAX_TRIES || wait > MAX_RETRY_WAIT_MS) {
      throw new SerperBusyError("O Serper pediu para abrandar.");
    }
    await sleep(wait);
  }
  pace.faster();
  if (!res.ok) {
    const body = (await res.text()).slice(0, 200);
    if (res.status === 401 || res.status === 403) {
      throw new SerperUnavailableError("O Serper recusou a SERPER_API_KEY.");
    }
    if (/credit/i.test(body)) throw new SerperUnavailableError("Sem créditos no Serper.");
    throw new Error(`Serper respondeu ${res.status}.`);
  }
  const data = (await res.json()) as { organic?: SearchHit[]; credits?: number };
  return {
    hits: (data.organic ?? []).filter((h) => typeof h?.link === "string"),
    credits: typeof data.credits === "number" ? data.credits : 1,
  };
}
