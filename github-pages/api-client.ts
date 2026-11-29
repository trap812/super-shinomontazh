export const API_UNAVAILABLE = "Онлайн-запись пока не подключена. Позвоните +7 (921) 363-20-25";

export function normalizeApiBase(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url.href.replace(/\/+$/, "");
  } catch { return null; }
}

export function createApiFetch(apiBase: unknown, origin: string, basePath: string, nativeFetch: typeof fetch): typeof fetch {
  const configuredBase = normalizeApiBase(apiBase);
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), origin + basePath);
    let apiPath: string | null = null;
    if (url.origin === origin) {
      if (url.pathname.startsWith("/api/")) apiPath = url.pathname;
      else if (url.pathname.startsWith(basePath + "api/")) apiPath = url.pathname.slice(basePath.length - 1);
    }
    if (!apiPath) return nativeFetch(input, init);
    const source = new Request(input instanceof Request ? input : url, init);
    if (source.signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (!configuredBase) return new Response(JSON.stringify({ error: API_UNAVAILABLE, message: API_UNAVAILABLE, code: "API_NOT_CONFIGURED" }), {
      status: 503, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
    const body = source.method === "GET" || source.method === "HEAD" ? undefined : await source.arrayBuffer();
    return nativeFetch(new Request(configuredBase + apiPath + url.search, {
      method: source.method, headers: source.headers,
      body,
      signal: source.signal, credentials: "omit", mode: "cors", redirect: "error",
      referrerPolicy: "no-referrer", cache: "no-store",
    }));
  };
}

