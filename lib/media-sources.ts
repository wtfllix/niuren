import storage from "../data/media-storage.json";

export const MEDIA_ROUTE_BASES: readonly string[] = [...storage.deliveryBases, ""];

export const DEFAULT_MEDIA_ROUTE_INDEX = 0;

export function getMediaRouteOrder(preferredRouteIndex: number) {
  const firstRouteIndex = Number.isInteger(preferredRouteIndex)
    && preferredRouteIndex >= 0
    && preferredRouteIndex < MEDIA_ROUTE_BASES.length
    ? preferredRouteIndex
    : DEFAULT_MEDIA_ROUTE_INDEX;

  return MEDIA_ROUTE_BASES.map((_, index) => index).slice(firstRouteIndex);
}

export function getMediaSource(mediaPath: string, routeIndex: number) {
  const routeBase = MEDIA_ROUTE_BASES[routeIndex];
  if (routeBase === undefined) throw new RangeError("Unknown media route");
  if (!routeBase) return mediaPath;
  return new URL(mediaPath, `${routeBase}/`).toString();
}
