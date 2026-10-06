"use client";

import { useEffect, useState } from "react";
import { ChinaMap } from "./china-map";
import { LocationModal } from "./location-modal";
import { emptyMapStats, mapProvinceData } from "./map-data";
import { displayLocationCity, type MapLocationStats, type UserLocation } from "@/lib/profile-location";
import { MODAL_PRIORITY, useModalPriority } from "@/lib/modal-priority";

type MapUser = { id: string; locationProvince: string | null; locationCity: string | null };
const dismissKey = (id: string) => `niuren:map-location-dismissed:${id}`;
function dismissed(id: string) {
  try { return Boolean(window.sessionStorage.getItem(dismissKey(id))); } catch { return false; }
}

export function MapExperience() {
  const [user, setUser] = useState<MapUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<MapLocationStats>(emptyMapStats);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState("");
  const [toast, setToast] = useState("");
  const [statsAttempt, setStatsAttempt] = useState(0);
  // Prevent announcements racing the profile request on entry to /map.
  useModalPriority(MODAL_PRIORITY.location, loading);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/account", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("资料读取失败，请重试。");
        return await response.json() as { user: MapUser | null };
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setUser(payload.user);
        setOpen(Boolean(payload.user && !payload.user.locationProvince && !dismissed(payload.user.id)));
      })
      .catch(() => { if (!controller.signal.aborted) setProfileError("资料读取失败，请重试。"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [profileAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/map/stats", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("地区统计暂时不可用。");
        return await response.json() as MapLocationStats;
      })
      .then((payload) => { if (!controller.signal.aborted) { setStats(payload); setStatsError(""); } })
      .catch(() => { if (!controller.signal.aborted) setStatsError("地区统计暂时不可用，请稍后重试。"); })
      .finally(() => { if (!controller.signal.aborted) setStatsLoading(false); });
    return () => controller.abort();
  }, [statsAttempt]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function close() {
    if (user) { try { window.sessionStorage.setItem(dismissKey(user.id), "1"); } catch {} }
    setOpen(false);
  }
  function saved(location: UserLocation) {
    setUser((current) => current ? { ...current, locationProvince: location.province, locationCity: location.city } : current);
    setOpen(false);
    setToast(location.province === "海外" ? "🐮 海外牛崽 +1！" : `🐮 ${displayLocationCity(location)}已被你点亮！`);
    setStatsLoading(true); setStatsError("");
    setStatsAttempt((value) => value + 1); // A refresh failure never turns a successful save into an error.
  }
  const location: UserLocation = { province: user?.locationProvince ?? null, city: user?.locationCity ?? null };

  return <>
    <div className="niuzai-profile-entry shell" aria-live="polite">
      {loading ? <span>正在读取我的资料…</span> : profileError ? <><span>{profileError}</span><button type="button" onClick={() => { setLoading(true); setProfileError(""); setProfileAttempt((value) => value + 1); }}>重试</button></> : user ? <>
        <span>{location.province ? `我的位置：${location.province}${location.city && location.province !== "海外" ? ` · ${location.city}` : ""}` : "我的位置：未填写"}</span>
        <button type="button" onClick={() => setOpen(true)}>{location.province ? "修改" : "填写位置"}</button>
      </> : <span>登录后可以点亮你的牛崽坐标</span>}
    </div>
    <div className="niuzai-map-load-state shell" aria-live="polite">
      {statsLoading ? <span>正在读取地区统计…</span> : null}
      {statsError ? <><span>{statsError}</span><button type="button" onClick={() => { setStatsLoading(true); setStatsError(""); setStatsAttempt((value) => value + 1); }}>重试统计</button></> : null}
    </div>
    <ChinaMap data={mapProvinceData(stats)} overseasData={{ province: "海外", count: stats.overseasCount, cityCount: 0, topCities: [] }} />
    {open && user ? <LocationModal location={location} onClose={close} onSaved={saved} /> : null}
    {toast ? <div className="niuzai-light-message" role="status">{toast}</div> : null}
  </>;
}
