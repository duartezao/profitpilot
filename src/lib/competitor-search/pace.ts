/**
 * Espaça pedidos para não bater em limites. Abranda para o dobro quando alguém
 * responde "demasiados pedidos" e volta aos poucos ao ritmo normal.
 */
export class Pace {
  private gap: number;
  private next = 0;
  private readonly baseMs: number;
  private readonly maxMs: number;

  constructor(baseMs: number, maxMs: number) {
    this.baseMs = baseMs;
    this.maxMs = maxMs;
    this.gap = baseMs;
  }

  get gapMs(): number {
    return this.gap;
  }

  /** Espera pela vez; devolve quanto esperou. */
  async wait(): Promise<number> {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.gap;
    if (at > now) await sleep(at - now);
    return at - now;
  }

  slower(): void {
    this.gap = Math.min(this.maxMs, this.gap * 2);
  }

  faster(): void {
    this.gap = Math.max(this.baseMs, this.gap * 0.97);
  }
}

/**
 * Pausa geral: quando vários sites diferentes recusam quase ao mesmo tempo, o
 * problema é o nosso endereço e não cada loja. Insistir só prolonga o bloqueio.
 */
export class Breaker {
  private refused = new Map<string, number>();
  private until = 0;
  private readonly hosts: number;
  private readonly windowMs: number;
  private readonly pauseMs: number;

  constructor(hosts: number, windowMs: number, pauseMs: number) {
    this.hosts = hosts;
    this.windowMs = windowMs;
    this.pauseMs = pauseMs;
  }

  refuse(host: string, now = Date.now()): void {
    this.refused.set(host, now);
    for (const [h, at] of this.refused) if (now - at > this.windowMs) this.refused.delete(h);
    if (this.refused.size >= this.hosts) {
      this.until = now + this.pauseMs;
      this.refused.clear();
    }
  }

  /** ms até poder voltar a pedir; 0 = livre. */
  remaining(now = Date.now()): number {
    return Math.max(0, this.until - now);
  }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** O servidor recusou por excesso de pedidos (430 é o código próprio do Shopify). */
export function isRateLimited(status: number, headers: Record<string, unknown>, body = ""): boolean {
  if (status === 429 || status === 430) return true;
  if (status !== 403 && status !== 503) return false;
  return (
    Boolean(headers["cf-mitigated"] ?? headers["retry-after"]) ||
    /<title>Just a moment|challenge-platform/i.test(body)
  );
}

/** `Retry-After` em ms (segundos ou data). null = não indicado. */
export function retryAfterMs(value: unknown, now = Date.now()): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}
