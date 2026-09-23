import { getDanmuRealtimeTopMessages } from "@/lib/danmu/client";
import { danmuRouteError, danmuRouteSuccess } from "@/lib/danmu/route";
import type { DanmuRealtimeTopMessagesResponse } from "@/lib/danmu/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REALTIME_TOP_CACHE_TTL_MS = 2_000;

let realtimeTopCache: {
  value: DanmuRealtimeTopMessagesResponse;
  expiresAt: number;
} | null = null;

let realtimeTopPending: Promise<DanmuRealtimeTopMessagesResponse> | null = null;

async function getCachedDanmuRealtimeTopMessages() {
  if (realtimeTopCache && realtimeTopCache.expiresAt > Date.now()) {
    return realtimeTopCache.value;
  }
  if (realtimeTopPending) return realtimeTopPending;

  const pending = (async () => {
    const value = await getDanmuRealtimeTopMessages();
    realtimeTopCache = {
      value,
      expiresAt: Date.now() + REALTIME_TOP_CACHE_TTL_MS,
    };
    return value;
  })();
  realtimeTopPending = pending;

  try {
    return await pending;
  } finally {
    if (realtimeTopPending === pending) realtimeTopPending = null;
  }
}

export async function GET() {
  try {
    return danmuRouteSuccess(await getCachedDanmuRealtimeTopMessages(), 10);
  } catch (error) {
    return danmuRouteError(error);
  }
}
