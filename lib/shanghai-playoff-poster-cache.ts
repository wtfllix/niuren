import { TEMPLATE_VERSION } from "@/lib/shanghai-playoff-poster-layout";

const cached = new Map<string, Buffer>();
const pending = new Map<string, Promise<Buffer>>();
const MAX_POSTERS = 24;

export function posterCacheKey(predictionId: string, updatedAt: string) {
  return `shanghai-playoff-poster:${TEMPLATE_VERSION}:${predictionId}:${updatedAt}`;
}

export async function getCachedShanghaiPlayoffPoster(
  predictionId: string,
  updatedAt: string,
  render: () => Promise<Buffer>,
) {
  const key = posterCacheKey(predictionId, updatedAt);
  const existing = cached.get(key);
  if (existing) {
    cached.delete(key);
    cached.set(key, existing);
    return existing;
  }
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;
  const work = Promise.resolve().then(render).then((buffer) => {
    cached.set(key, buffer);
    if (cached.size > MAX_POSTERS) cached.delete(cached.keys().next().value!);
    return buffer;
  }).finally(() => { pending.delete(key); });
  pending.set(key, work);
  return work;
}
