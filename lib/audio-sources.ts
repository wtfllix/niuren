export const AUDIO_ROUTE_BASES = [
  "https://audio-axis-b.niu123.net",
  "https://audio-axis-c.niu123.net",
  "",
] as const;

export const DEFAULT_AUDIO_ROUTE_INDEX = 0;

export function getAudioRouteOrder(preferredRouteIndex: number) {
  const firstRouteIndex = Number.isInteger(preferredRouteIndex)
    && preferredRouteIndex >= 0
    && preferredRouteIndex < AUDIO_ROUTE_BASES.length
    ? preferredRouteIndex
    : DEFAULT_AUDIO_ROUTE_INDEX;

  return AUDIO_ROUTE_BASES.map((_, index) => index).slice(firstRouteIndex);
}

export function getAudioSource(trackPath: string, routeIndex: number) {
  const routeBase = AUDIO_ROUTE_BASES[routeIndex];
  if (routeBase === undefined) throw new RangeError("Unknown audio route");
  if (!routeBase) return trackPath;
  return new URL(trackPath, `${routeBase}/`).toString();
}
