import type { MapLocationStats } from "@/lib/profile-location";
import type { ProvinceMapData } from "./map-types";
import { provinces } from "./provinces";

export const emptyMapStats: MapLocationStats = { provinceStats: [], cityStats: [], overseasCount: 0 };
export function mapProvinceData(stats: MapLocationStats): ProvinceMapData[] {
  return provinces.map(({ province, fullName }) => {
    const cities = stats.cityStats.filter((item) => item.province === fullName);
    return {
      province,
      count: stats.provinceStats.find((item) => item.province === fullName)?.count ?? 0,
      cityCount: cities.length,
      topCities: cities.map(({ city, count }) => ({ city, count })).sort((a, b) => b.count - a.count),
    };
  });
}
