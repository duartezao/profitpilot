import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const SESSION_COOKIE = "pp_session";

const AUTH_PATHS = new Set(["/login", "/registo"]);

const PUBLIC_FILE = /\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$/i;

function hasSession(request: NextRequest): boolean {
  return Boolean(request.cookies.get(SESSION_COOKIE)?.value);
}

function applySecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  // CSP base — Next precisa de inline scripts/styles; restringe origens e frames.
  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https:",
      "worker-src 'self'",
      "manifest-src 'self'",
    ].join("; "),
  );
  if (process.env.NODE_ENV === "production") {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload",
    );
  }
  return response;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    PUBLIC_FILE.test(pathname)
  ) {
    return applySecurityHeaders(NextResponse.next());
  }

  // Cron, webhooks e API v1 (OpenBot) — autenticação própria na route
  // (HMAC / CRON_SECRET / OPENBOT_API_TOKEN).
  if (
    pathname.startsWith("/api/cron/") ||
    pathname.startsWith("/api/webhooks/") ||
    pathname.startsWith("/api/v1/")
  ) {
    return applySecurityHeaders(NextResponse.next());
  }

  // Link público do Google Competitors: o código no endereço é validado na página.
  // Só leitura: nada que não seja abrir a página passa daqui.
  if (pathname.startsWith("/partilha/")) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return applySecurityHeaders(new NextResponse(null, { status: 405 }));
    }
    const response = applySecurityHeaders(NextResponse.next());
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  const authed = hasSession(request);

  // /login e /registo: NÃO redirecionar só porque existe cookie.
  // Cookie inválido/órfão (sem membership) causava loop infinito login↔dashboard.
  if (AUTH_PATHS.has(pathname)) {
    return applySecurityHeaders(NextResponse.next());
  }

  if (!authed) {
    if (pathname.startsWith("/api/")) {
      return applySecurityHeaders(
        NextResponse.json({ error: "Não autenticado." }, { status: 401 }),
      );
    }
    const login = new URL("/login", request.url);
    if (pathname !== "/") {
      login.searchParams.set("next", pathname + request.nextUrl.search);
    }
    return applySecurityHeaders(NextResponse.redirect(login));
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
