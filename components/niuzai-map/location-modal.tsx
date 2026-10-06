"use client";

import { useState } from "react";
import { AccountDialog } from "@/components/account-controls";
import { locationOptions, locationOptionByProvince } from "@/data/niuzai-map/location-options";
import { locationSubmitLabel, validateLocation, type UserLocation } from "@/lib/profile-location";
import { MODAL_PRIORITY } from "@/lib/modal-priority";

export function LocationModal({ location, onClose, onSaved }: { location: UserLocation; onClose: () => void; onSaved: (location: UserLocation) => void }) {
  const [province, setProvince] = useState(location.province ?? "");
  const [city, setCity] = useState(location.city ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const option = locationOptionByProvince.get(province);
  const selected = { province, city: province === "海外" ? null : option?.fixedCity ?? city };
  const valid = validateLocation(selected);

  async function save() {
    if (!valid || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/v1/profile/location", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(valid),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "保存失败，请稍后重试。");
      onSaved({ province: payload.province, city: payload.city });
    } catch (error) {
      setError(error instanceof Error ? error.message : "保存失败，请稍后重试。");
      setBusy(false);
    }
  }

  return <AccountDialog title="🐮 点亮你的牛崽坐标" onClose={onClose} priority={MODAL_PRIORITY.location}>
    <p>选择你所在的省份和城市，一起点亮牛崽地图。</p>
    <form className="niuzai-location-form" onSubmit={(event) => { event.preventDefault(); void save(); }} aria-busy={busy}>
      <label>省份<select aria-label="选择省份" value={province} disabled={busy} onChange={(event) => {
        const next = event.target.value;
        setProvince(next); setCity(locationOptionByProvince.get(next)?.fixedCity ?? ""); setError("");
      }} required>
        <option value="">选择省份</option>
        {locationOptions.map((item) => <option key={item.province} value={item.province}>{item.province}</option>)}
      </select></label>
      {!option?.fixedCity && province !== "海外" ? <label>城市<select aria-label="选择城市" value={city} disabled={busy || !option?.cities} onChange={(event) => { setCity(event.target.value); setError(""); }} required>
        <option value="">选择城市</option>
        {option?.cities?.map((name) => <option key={name} value={name}>{name}</option>)}
      </select></label> : null}
      {error ? <p role="alert" className="account-error">{error}</p> : null}
      <button type="submit" disabled={busy || !valid}>{busy ? "正在点亮…" : locationSubmitLabel(selected)}</button>
      <button type="button" className="account-secondary" onClick={onClose}>暂不填写</button>
    </form>
    <p className="account-fine">🔒 仅用于地区人数统计，不展示个人位置。</p>
  </AccountDialog>;
}
