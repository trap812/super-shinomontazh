const ALLOWED_HEADERS = ["Content-Type", "Authorization", "Idempotency-Key"];

/** One exact origin, e.g. https://trap812.github.io (no path or trailing slash). */
export function configuredSiteOrigin(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.includes("*")) return null;
  try {
    const parsed = new URL(value);
    if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    return value === parsed.origin ? value : null;
  } catch { return null; }
}

/** Preserve existing same-origin CSRF rules unless a valid opt-in origin matches. */
export function allowsWriteOrigin(request: Request, publicSiteOrigin: unknown): boolean {
  const origin = request.headers.get("origin");
  const configured = configuredSiteOrigin(publicSiteOrigin);
  if (origin && configured && origin === configured) return true;
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  return !origin || origin === new URL(request.url).origin;
}

function routeMethods(pathname: string): string[] | null {
  const path = pathname.replace(/\/$/, "");
  if (path === "/api/availability") return ["GET", "OPTIONS"];
  if (path === "/api/bookings") return ["POST", "OPTIONS"];
  if (path === "/api/admin/bookings") return ["GET", "OPTIONS"];
  if (/^\/api\/admin\/bookings\/[^/]+$/.test(path)) return ["PATCH", "OPTIONS"];
  if (path === "/api/admin/days") return ["GET", "PUT", "OPTIONS"];
  return null;
}

function addVary(headers: Headers, values: string[]) {
  const current = (headers.get("Vary") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  for (const value of values) if (!current.some((item) => item.toLowerCase() === value.toLowerCase())) current.push(value);
  headers.set("Vary", current.join(", "));
}

function corsResponse(response: Response, allowedOrigin: string | null, preflight = false, methods: string[] = []) {
  const headers = new Headers(response.headers);
  addVary(headers, preflight ? ["Origin", "Access-Control-Request-Method", "Access-Control-Request-Headers"] : ["Origin"]);
  // This API deliberately uses explicit Authorization, never cross-site cookies.
  headers.delete("Access-Control-Allow-Credentials");
  headers.delete("Access-Control-Allow-Origin");
  if (allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
    if (preflight) {
      headers.set("Access-Control-Allow-Methods", methods.join(", "));
      headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS.join(", "));
      headers.set("Access-Control-Max-Age", "600");
    }
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function withApiCors(request: Request, publicSiteOrigin: unknown, run: () => Response | Promise<Response>): Promise<Response> {
  const methods = routeMethods(new URL(request.url).pathname);
  if (!methods) return run();
  const configured = configuredSiteOrigin(publicSiteOrigin);
  const origin = request.headers.get("origin");
  const allowedOrigin = origin && configured && origin === configured ? configured : null;
  if (request.method === "OPTIONS") {
    const sameOrigin = origin === new URL(request.url).origin;
    if (origin && !allowedOrigin && !sameOrigin) {
      return corsResponse(Response.json({ error: "Этот источник не разрешён для API." }, { status: 403 }), null, true);
    }
    const method = request.headers.get("access-control-request-method");
    const requestedHeaders = (request.headers.get("access-control-request-headers") ?? "")
      .split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
    if (method && !methods.includes(method.toUpperCase())) {
      return corsResponse(Response.json({ error: "Этот метод не поддерживается." }, { status: 405, headers: { Allow: methods.join(", ") } }), allowedOrigin, true, methods);
    }
    if (requestedHeaders.some((header) => !ALLOWED_HEADERS.some((allowed) => allowed.toLowerCase() === header))) {
      return corsResponse(Response.json({ error: "Переданы неподдерживаемые заголовки." }, { status: 400 }), allowedOrigin, true, methods);
    }
    return corsResponse(new Response(null, { status: 204, headers: { Allow: methods.join(", "), "Cache-Control": "no-store" } }), allowedOrigin, true, methods);
  }
  try {
    return corsResponse(await run(), allowedOrigin);
  } catch {
    return corsResponse(Response.json({ error: "API временно недоступен. Попробуйте позже или позвоните нам." }, { status: 503 }), allowedOrigin);
  }
}
