import assert from "node:assert/strict";
import { expect } from "@playwright/test";
export const mobileRoutes = [{name:"home",path:"/"},{name:"danmu",path:"/danmu"},{name:"stats",path:"/stats"},{name:"ranking",path:"/ranking"}];
export const multipageRoutes = [
  { path: "/", name: "home", current: "主页" },
  { path: "/say", name: "say", current: "互动" },
  { path: "/ranking", name: "ranking", current: "互动" },
  { path: "/map", name: "map", current: "互动" },
  { path: "/games/shanghai-2026-group", name: "shanghai-group", current: "互动" },
  { path: "/games/shanghai-2026-playoffs", name: "shanghai-playoffs", current: "互动" },
  { path: "/danmu", name: "danmu", current: "弹幕" },
  { path: "/danmu/hot", name: "danmu-hot", current: "弹幕" },
  { path: "/pubg", name: "pubg", current: "工具" },
  { path: "/stats", name: "stats", current: "更多" },
  { path: "/calf-note", name: "calf-note", current: "更多" },
  { path: "/people", name: "people", current: null },
  { path: "/privacy", name: "privacy", current: null },
  { path: "/account", name: "account", current: null },
];

const limits = {320:190,375:176,390:176,430:176,768:142,1024:142,1440:88};
export function assertMobileLayout(key,value,width,phase="after") {
  assert(value.header, `${key}: missing header`);
  assert(!value.overflow, `${key}: horizontal overflow`);
  if(phase === "before") return;
    if (value.header.h > limits[width]) throw new Error(`${key}: header ${value.header.h} > ${limits[width]}`);
    if (value.items.some((item) => item.h < 44)) throw new Error(`${key}: touch target below 44px`);
    if (value.account && value.account.h < 44) throw new Error(`${key}: avatar below 44px`);
    if (value.navRows > 2) throw new Error(`${key}: navigation uses ${value.navRows} rows`);
    if (value.items.length !== 4) throw new Error(`${key}: compact navigation entries ${value.items.length}`);
    if (value.headerPosition !== "relative") throw new Error(`${key}: header is not relative`);
    if (value.banner) {
      const expectedInset = width <= 430 ? "-7px -8px" : "-12px -16px";
      if (value.banner.pseudoInset !== expectedInset) throw new Error(`${key}: banner inset ${value.banner.pseudoInset}`);
      if (value.banner.pseudoShadow.includes("0px 2px 0px")) throw new Error(`${key}: banner still has strong edge`);
    }

}

const maxHeights={1440:88,1024:136,768:136,390:170,320:190};
const BANNER_ROUTES=new Set(["danmu","danmu-hot","stats","privacy"]);
export function assertMultipageLayout(label,data,width,route) {
 expect(data.header,`${label} missing header`).not.toBeNull();
 expect(data.brandAttr,`${label} missing brand scope`).toBe("v1");
 expect(data.scrollWidth,`${label} horizontal overflow`).toBeLessThanOrEqual(data.clientWidth);
 expect(data.header.height,`${label} header height`).toBeLessThanOrEqual(maxHeights[width]);
 expect(data.current[0]??null,`${label} current navigation`).toBe(route.path === "/" ? route.current : null);
 if(BANNER_ROUTES.has(route.name)) {
  expect(data.banner,`${label} missing banner`).not.toBeNull();
  expect(data.bannerPseudo.content,`${label} banner pseudo`).toBe('""');
  expect(data.banner.x,`${label} banner left`).toBeGreaterThanOrEqual(0);
  expect(data.banner.right,`${label} banner right`).toBeLessThanOrEqual(width);
 }
}
