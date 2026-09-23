import type { Province } from "./map-types";

// Chinese administrative codes link the SVG geometry to stable route slugs and API names.
export const provinces: readonly Province[] = [
  { code: "110000", province: "北京", fullName: "北京市", slug: "beijing" },
  { code: "120000", province: "天津", fullName: "天津市", slug: "tianjin" },
  { code: "130000", province: "河北", fullName: "河北省", slug: "hebei" },
  { code: "140000", province: "山西", fullName: "山西省", slug: "shanxi" },
  { code: "150000", province: "内蒙古", fullName: "内蒙古自治区", slug: "inner-mongolia" },
  { code: "210000", province: "辽宁", fullName: "辽宁省", slug: "liaoning" },
  { code: "220000", province: "吉林", fullName: "吉林省", slug: "jilin" },
  { code: "230000", province: "黑龙江", fullName: "黑龙江省", slug: "heilongjiang" },
  { code: "310000", province: "上海", fullName: "上海市", slug: "shanghai" },
  { code: "320000", province: "江苏", fullName: "江苏省", slug: "jiangsu" },
  { code: "330000", province: "浙江", fullName: "浙江省", slug: "zhejiang" },
  { code: "340000", province: "安徽", fullName: "安徽省", slug: "anhui" },
  { code: "350000", province: "福建", fullName: "福建省", slug: "fujian" },
  { code: "360000", province: "江西", fullName: "江西省", slug: "jiangxi" },
  { code: "370000", province: "山东", fullName: "山东省", slug: "shandong" },
  { code: "410000", province: "河南", fullName: "河南省", slug: "henan" },
  { code: "420000", province: "湖北", fullName: "湖北省", slug: "hubei" },
  { code: "430000", province: "湖南", fullName: "湖南省", slug: "hunan" },
  { code: "440000", province: "广东", fullName: "广东省", slug: "guangdong" },
  { code: "450000", province: "广西", fullName: "广西壮族自治区", slug: "guangxi" },
  { code: "460000", province: "海南", fullName: "海南省", slug: "hainan" },
  { code: "500000", province: "重庆", fullName: "重庆市", slug: "chongqing" },
  { code: "510000", province: "四川", fullName: "四川省", slug: "sichuan" },
  { code: "520000", province: "贵州", fullName: "贵州省", slug: "guizhou" },
  { code: "530000", province: "云南", fullName: "云南省", slug: "yunnan" },
  { code: "540000", province: "西藏", fullName: "西藏自治区", slug: "tibet" },
  { code: "610000", province: "陕西", fullName: "陕西省", slug: "shaanxi" },
  { code: "620000", province: "甘肃", fullName: "甘肃省", slug: "gansu" },
  { code: "630000", province: "青海", fullName: "青海省", slug: "qinghai" },
  { code: "640000", province: "宁夏", fullName: "宁夏回族自治区", slug: "ningxia" },
  { code: "650000", province: "新疆", fullName: "新疆维吾尔自治区", slug: "xinjiang" },
  { code: "710000", province: "台湾", fullName: "台湾省", slug: "taiwan" },
  { code: "810000", province: "香港", fullName: "香港特别行政区", slug: "hongkong" },
  { code: "820000", province: "澳门", fullName: "澳门特别行政区", slug: "macau" },
];

export const provinceByCode = new Map(provinces.map((province) => [province.code, province]));
export const provinceBySlug = new Map(provinces.map((province) => [province.slug, province]));
