import "server-only";

export function isLocalSameOriginRequest(request: Request) {
  if (process.env.NODE_ENV !== "development") return false;

  const host = request.headers.get("host") ?? "";
  const hostname = host.startsWith("[")
    ? host.slice(1, host.indexOf("]"))
    : host.split(":")[0];
  if (!["localhost", "127.0.0.1", "::1"].includes(hostname)) return false;

  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Browser GET requests do not consistently include Origin. For local read-only
 * routes, accept an explicit same-site fetch or a same-host referer as well.
 * Mutating routes should continue to require isLocalSameOriginRequest().
 */
export function isLocalReadRequest(request: Request) {
  if (isLocalSameOriginRequest(request)) return true;
  if (process.env.NODE_ENV !== "development") return false;
  const host = request.headers.get("host") ?? "";
  const hostname = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.split(":")[0];
  if (!["localhost", "127.0.0.1", "::1"].includes(hostname)) return false;
  if (request.headers.get("sec-fetch-site") === "same-origin") return true;
  try {
    const referer = request.headers.get("referer");
    return Boolean(referer && new URL(referer).host === host);
  } catch {
    return false;
  }
}
