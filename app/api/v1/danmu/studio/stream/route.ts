import { getCommentAdminIdentity } from "@/lib/comment-admin";
import { DanmuApiError } from "@/lib/danmu/client";
import { openDanmuStudioEventStream } from "@/lib/danmu/studio-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function unavailable(status: 502 | 503) {
  return Response.json(
    { error: { code: "STUDIO_STREAM_UNAVAILABLE", message: "实时事件流暂时不可用" } },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

function streamUpstreamBody(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader();
  let settled = false;
  const cleanup = () => {
    if (settled) return;
    settled = true;
    signal.removeEventListener("abort", onAbort);
  };
  const onAbort = () => {
    void reader.cancel(signal.reason).catch(() => undefined);
  };
  signal.addEventListener("abort", onAbort, { once: true });

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await reader.read();
        if (next.done) {
          cleanup();
          controller.close();
        } else {
          controller.enqueue(next.value);
        }
      } catch (error) {
        cleanup();
        controller.error(error);
      }
    },
    async cancel(reason) {
      cleanup();
      await reader.cancel(reason).catch(() => undefined);
    },
  });
}

export async function GET(request: Request) {
  if (!await getCommentAdminIdentity(request.headers)) {
    return Response.json(
      { error: { code: "UNAUTHORIZED", message: "没有主播工作台权限" } },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  let upstream: Response;
  try {
    upstream = await openDanmuStudioEventStream(request.headers.get("last-event-id"), request.signal);
  } catch (error) {
    return unavailable(error instanceof DanmuApiError && error.status === 502 ? 502 : 503);
  }

  const contentType = upstream.headers.get("content-type")?.toLowerCase() ?? "";
  if (!upstream.ok || !upstream.body || !contentType.startsWith("text/event-stream")) {
    await upstream.body?.cancel().catch(() => undefined);
    return unavailable(502);
  }

  return new Response(streamUpstreamBody(upstream.body, request.signal), {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
