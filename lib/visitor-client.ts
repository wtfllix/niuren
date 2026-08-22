export type VisitorCountResponse = {
  count?: number;
  enabled?: boolean;
};

export async function registerAndGetVisitorCount(signal?: AbortSignal) {
  try {
    const response = await fetch("/api/v1/visitors", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
    if (!response.ok) return null;
    const result = await response.json() as VisitorCountResponse;
    if (
      !result.enabled
      || !Number.isSafeInteger(result.count)
      || Number(result.count) < 1
    ) {
      return null;
    }
    return Number(result.count);
  } catch {
    return null;
  }
}
