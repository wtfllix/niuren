import type { CurrentLocation, ProvinceMapData } from "./map-types";
import { provinces } from "./provinces";

// Replace this export with the GET /api/map/provinces response when the API is ready.
const litProvinces: ProvinceMapData[] = [
  { province: "四川", count: 426, cityCount: 12, todayNew: 7, topCities: [{ city: "成都", count: 227 }, { city: "绵阳", count: 54 }, { city: "南充", count: 31 }] },
  { province: "广东", count: 830, cityCount: 18, todayNew: 15, topCities: [{ city: "广州", count: 282 }, { city: "深圳", count: 251 }, { city: "佛山", count: 68 }] },
  { province: "北京", count: 310, cityCount: 1, todayNew: 5, topCities: [{ city: "北京", count: 310 }] },
  { province: "上海", count: 403, cityCount: 1, todayNew: 6, topCities: [{ city: "上海", count: 403 }] },
  { province: "浙江", count: 620, cityCount: 11, todayNew: 9, topCities: [{ city: "杭州", count: 255 }, { city: "宁波", count: 104 }, { city: "温州", count: 67 }] },
  { province: "江苏", count: 555, cityCount: 13, todayNew: 9, topCities: [{ city: "南京", count: 171 }, { city: "苏州", count: 138 }, { city: "无锡", count: 74 }] },
  { province: "山东", count: 480, cityCount: 15, todayNew: 8, topCities: [{ city: "济南", count: 134 }, { city: "青岛", count: 122 }, { city: "烟台", count: 46 }] },
  { province: "河南", count: 420, cityCount: 13, todayNew: 6, topCities: [{ city: "郑州", count: 183 }, { city: "洛阳", count: 57 }, { city: "开封", count: 33 }] },
  { province: "河北", count: 300, cityCount: 10, todayNew: 4, topCities: [{ city: "石家庄", count: 92 }, { city: "唐山", count: 58 }, { city: "保定", count: 43 }] },
  { province: "湖北", count: 400, cityCount: 12, todayNew: 6, topCities: [{ city: "武汉", count: 204 }, { city: "宜昌", count: 51 }, { city: "襄阳", count: 38 }] },
  { province: "湖南", count: 365, cityCount: 11, todayNew: 5, topCities: [{ city: "长沙", count: 172 }, { city: "株洲", count: 45 }, { city: "衡阳", count: 39 }] },
  { province: "重庆", count: 270, cityCount: 1, todayNew: 4, topCities: [{ city: "重庆", count: 270 }] },
  { province: "福建", count: 330, cityCount: 8, todayNew: 5, topCities: [{ city: "福州", count: 108 }, { city: "厦门", count: 94 }, { city: "泉州", count: 56 }] },
  { province: "安徽", count: 280, cityCount: 9, todayNew: 3, topCities: [{ city: "合肥", count: 116 }, { city: "芜湖", count: 51 }, { city: "蚌埠", count: 27 }] },
  { province: "陕西", count: 275, cityCount: 8, todayNew: 4, topCities: [{ city: "西安", count: 165 }, { city: "咸阳", count: 35 }, { city: "宝鸡", count: 26 }] },
  { province: "辽宁", count: 260, cityCount: 9, todayNew: 4, topCities: [{ city: "沈阳", count: 112 }, { city: "大连", count: 91 }, { city: "鞍山", count: 21 }] },
  { province: "云南", count: 225, cityCount: 8, todayNew: 3, topCities: [{ city: "昆明", count: 123 }, { city: "大理", count: 29 }, { city: "曲靖", count: 24 }] },
  { province: "广西", count: 210, cityCount: 7, todayNew: 3, topCities: [{ city: "南宁", count: 94 }, { city: "桂林", count: 47 }, { city: "柳州", count: 33 }] },
  { province: "贵州", count: 180, cityCount: 6, todayNew: 2, topCities: [{ city: "贵阳", count: 86 }, { city: "遵义", count: 38 }, { city: "六盘水", count: 21 }] },
  { province: "天津", count: 160, cityCount: 1, todayNew: 2, topCities: [{ city: "天津", count: 160 }] },
  { province: "江西", count: 340, cityCount: 9, todayNew: 6, topCities: [{ city: "南昌", count: 134 }, { city: "赣州", count: 64 }, { city: "九江", count: 39 }] },
  { province: "新疆", count: 300, cityCount: 8, todayNew: 5, topCities: [{ city: "乌鲁木齐", count: 153 }, { city: "伊宁", count: 44 }, { city: "喀什", count: 31 }] },
  { province: "海南", count: 277, cityCount: 6, todayNew: 5, topCities: [{ city: "海口", count: 117 }, { city: "三亚", count: 95 }, { city: "琼海", count: 25 }] },
];

const litByName = new Map(litProvinces.map((item) => [item.province, item]));

export const mockProvinceData: ProvinceMapData[] = provinces.map(({ province }) =>
  litByName.get(province) ?? { province, count: 0, cityCount: 0, todayNew: 0, topCities: [] },
);

export const mockCurrentLocation: CurrentLocation = {
  province: "四川",
  city: "成都",
  confirmed: false,
};

export const mockOverseasData: ProvinceMapData = {
  province: "海外",
  count: 186,
  cityCount: 12,
  todayNew: 3,
  topCities: [{ city: "东京", count: 53 }, { city: "悉尼", count: 35 }, { city: "温哥华", count: 27 }],
};
