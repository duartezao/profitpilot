import "server-only";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import { Breaker, isRateLimited, Pace, retryAfterMs, sleep } from "@/lib/competitor-search/pace";

/**
 * GET de sites desconhecidos. Os endereços vêm do Google e de páginas de
 * terceiros, por isso: só http(s) nas portas normais, nunca IPs privados
 * (verificado na ligação, também após redirects) e tamanho limitado.
 */

const MAX_BYTES = 3_000_000;
const MAX_REDIRECTS = 5;
/** 2 pedidos/s no total: quase todas as lojas estão atrás da mesma proteção do Shopify. */
const GAP_MS = Number(process.env.COMPETITOR_CRAWL_GAP_MS) || 500;
const pace = new Pace(GAP_MS, GAP_MS * 3);
const breaker = new Breaker(3, 120_000, 20 * 60_000);

/** ms de pausa geral por fazer (0 = pode abrir sites). */
export const crawlPauseMs = () => breaker.remaining();

const MAX_RETRY_WAIT_MS = 5000;
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5",
  "Accept-Encoding": "gzip, deflate, br",
};

const blocked = new net.BlockList();
for (const [addr, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(addr, bits, "ipv4");
}
for (const [addr, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]] as const) {
  blocked.addSubnet(addr, bits, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  const ip = mapped ?? address;
  const family = net.isIP(ip);
  if (family === 0) return false;
  return !blocked.check(ip, family === 6 ? "ipv6" : "ipv4");
}

const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses.filter((a) => isPublicAddress(a.address));
    if (list.length === 0) {
      return callback(new Error("Endereço não público"), "", 0);
    }
    if (options.all) {
      return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    }
    callback(null, list[0]!.address, list[0]!.family);
  });
};

export type FetchedPage = {
  url: string;
  status: number;
  body: string;
  /** O site recusou por excesso de pedidos: não diz nada sobre a loja. */
  limited: boolean;
};

type Options = { timeoutMs?: number };

export async function safeGet(url: string, opts: Options = {}): Promise<FetchedPage | null> {
  let deadline = Date.now() + (opts.timeoutMs ?? 9000);
  let current = url;
  let retried = false;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    let res: RawResponse;
    // Esperar pela vez não conta para o tempo limite do site
    deadline += await pace.wait();
    if (breaker.remaining() > 0) return { url: current, status: 0, body: "", limited: true };
    try {
      res = await request(current, deadline, true);
    } catch (e) {
      // Há lojas com o certificado estragado; só lemos páginas públicas
      if (!isCertificateError(e)) return null;
      try {
        res = await request(current, deadline, false);
      } catch {
        return null;
      }
    }
    if (res.location) {
      try {
        current = new URL(res.location, current).toString();
      } catch {
        return null;
      }
      continue;
    }
    const limited = isRateLimited(res.status, res.headers, res.body);
    if (limited) {
      pace.slower();
      const wait = retryAfterMs(res.headers["retry-after"]) ?? 2000;
      // Pedido de verificação do Cloudflare: não se repete, espera-se
      const challenged = Boolean(res.headers["cf-mitigated"]);
      if (!challenged && !retried && wait <= MAX_RETRY_WAIT_MS) {
        retried = true;
        deadline += wait;
        i--;
        await sleep(wait);
        continue;
      }
      breaker.refuse(new URL(current).hostname.replace(/^www\./, ""));
    } else {
      pace.faster();
    }
    return { url: current, status: res.status, body: res.body, limited };
  }
  return null;
}

type RawResponse = {
  status: number;
  location: string | null;
  headers: http.IncomingHttpHeaders;
  body: string;
};

function isCertificateError(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException)?.code ?? "";
  return /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME/.test(code);
}

function request(url: string, deadline: number, verifyTls: boolean): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new Error("timeout"));
    if (!/^https?:$/.test(u.protocol) || u.port || net.isIP(u.hostname.replace(/^\[|\]$/g, ""))) {
      return reject(new Error("URL não permitido"));
    }
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.get(
      u,
      { headers: HEADERS, lookup: guardedLookup, rejectUnauthorized: verifyTls },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return finish(() => resolve({ status, location: res.headers.location!, headers: res.headers, body: "" }));
        }
        const type = res.headers["content-type"] ?? "text/html";
        if (!/text|html|json|xml/i.test(type)) {
          req.destroy();
          return finish(() => resolve({ status, location: null, headers: res.headers, body: "" }));
        }
        const enc = res.headers["content-encoding"];
        const stream =
          enc === "br"
            ? res.pipe(zlib.createBrotliDecompress())
            : enc === "gzip" || enc === "deflate"
              ? res.pipe(zlib.createUnzip())
              : res;
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () =>
          finish(() =>
            resolve({
              status,
              location: null,
              headers: res.headers,
              body: Buffer.concat(chunks).toString("utf8"),
            }),
          );
        stream.on("data", (c: Buffer) => {
          chunks.push(c);
          size += c.length;
          if (size > MAX_BYTES) {
            done();
            req.destroy();
          }
        });
        stream.on("end", done);
        stream.on("error", (e) => finish(() => reject(e)));
        res.on("error", (e) => finish(() => reject(e)));
      },
    );
    let settled = false;
    const timer = setTimeout(() => {
      finish(() => reject(new Error("timeout")));
      req.destroy();
    }, remaining);
    function finish(fn: () => void) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    }
    req.on("error", (e) => finish(() => reject(e)));
  });
}
