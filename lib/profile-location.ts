import { locationOptionByProvince } from "@/data/niuzai-map/location-options";

export type UserLocation = { province: string | null; city: string | null };
export type MapLocationStats = {
  provinceStats: { province: string; count: number }[];
  cityStats: { province: string; city: string; count: number }[];
  overseasCount: number;
};
export const MIN_PUBLIC_CITY_COUNT = 3;

export function validateLocation(body: unknown): UserLocation | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some((key) => key !== "province" && key !== "city")) return null;
  if (typeof input.province !== "string") return null;
  const option = locationOptionByProvince.get(input.province);
  if (!option) return null;
  if (option.province === "海外") return { province: "海外", city: null };
  if (typeof input.city !== "string") return null;
  if (option.fixedCity ? input.city !== option.fixedCity : !option.cities?.includes(input.city)) return null;
  return { province: option.province, city: input.city };
}

export function displayLocationCity(location: UserLocation) {
  return location.province === "海外" ? "海外" : (location.city ?? "").replace(/市$/, "");
}

export function locationSubmitLabel(location: UserLocation) {
  return validateLocation(location) ? `点亮${displayLocationCity(location)}` : "点亮地图";
}
