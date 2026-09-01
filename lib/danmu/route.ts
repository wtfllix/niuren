import { DanmuApiError } from "@/lib/danmu/client";

export function danmuRouteError(error: unknown) {
  const known = error instanceof DanmuApiError
    ? error
    : new DanmuApiError("INTERNAL_ERROR", "弹幕数据暂时不可用");
  return Response.json(
    { error: { code: known.code, message: known.message } },
    { status: known.status, headers: { "Cache-Control": "no-store" } },
  );
}

export function danmuRouteSuccess(value: unknown, maxAge: number) {
  return Response.json(value, {
    headers: { "Cache-Control": `public, max-age=0, s-maxage=${maxAge}, stale-while-revalidate=${maxAge}` },
  });
}
