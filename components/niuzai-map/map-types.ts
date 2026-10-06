export type TopCity = { city: string; count: number };

// View model derived from GET /api/v1/map/stats.
export type ProvinceMapData = {
  province: string;
  count: number;
  cityCount: number;
  topCities: TopCity[];
};

export type Province = {
  code: string;
  province: string;
  fullName: string;
  slug: string;
};
