export type TopCity = { city: string; count: number };

// Matches the planned GET /api/map/provinces response item.
export type ProvinceMapData = {
  province: string;
  count: number;
  cityCount: number;
  todayNew: number;
  topCities: TopCity[];
};

export type Province = {
  code: string;
  province: string;
  fullName: string;
  slug: string;
};

export type CurrentLocation = {
  province: string;
  city: string;
  confirmed: boolean;
};
