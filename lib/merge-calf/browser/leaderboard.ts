import type { MergeCalfRun } from "@/lib/merge-calf/core/score";
import type { MergeCalfLeaderboardResponse, MergeCalfSubmitResponse } from "@/lib/merge-calf/leaderboard-types";

export const SCORE_REQUEST_TIMEOUT_MS = 12_000;

async function request(path: string, init: RequestInit, signal?: AbortSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, SCORE_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...init, signal: controller.signal });
    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid response");
    return { response, data };
  } catch {
    throw new Error(timedOut ? "请求超时，成绩会保留，请稍后重试。" : "网络连接失败，请稍后重试。");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export async function fetchMergeCalfLeaderboard(signal?: AbortSignal): Promise<MergeCalfLeaderboardResponse | null> {
  try {
    const { response, data } = await request("/api/v1/merge-calf/leaderboard", {}, signal);
    if (!response.ok || data.error) throw new Error(data.error || "排行榜服务暂时不可用。");
    if (!Array.isArray(data.entries) || typeof data.enabled !== "boolean" || typeof data.signedIn !== "boolean") throw new Error("榜单响应无效，请稍后重试。");
    return data as MergeCalfLeaderboardResponse;
  } catch (error) {
    if (signal?.aborted) return null;
    return { enabled: false, signedIn: false, accountId: null, entries: [], viewer: null, total: 0,
      error: error instanceof Error ? error.message : "排行榜暂时不可用。" };
  }
}

function retryDelay(value: string | null) {
  if (!value) return 60_000;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(delay) ? Math.max(1000, Math.min(3_600_000, delay)) : 60_000;
}

export async function submitMergeCalfRun(run: MergeCalfRun, accountId: string, signal?: AbortSignal): Promise<MergeCalfSubmitResponse> {
  try {
    const { response, data } = await request("/api/v1/merge-calf/scores", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Merge-Calf-Account": accountId }, body: JSON.stringify(run),
    }, signal);
    return { ...data, status: response.status, saved: response.ok && data.saved === true,
      retryAfterMs: response.status === 429 ? retryDelay(response.headers.get("Retry-After")) : undefined };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "成绩提交失败。", status: 0, saved: false };
  }
}
