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
