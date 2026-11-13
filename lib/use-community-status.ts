"use client";

import { useEffect, useState } from "react";

type CommunityStatus = { enabled?: boolean };

let pending: Promise<boolean> | null = null;

/** 同一页面只请求一次；导航「小牛书入口」与评分旁投稿入口共用结果，避免重复探活。 */
function communityStatus() {
  pending ??= fetch("/api/community/status", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() as Promise<CommunityStatus> : null))
    .then((status) => status?.enabled === true)
    .catch(() => false);
  return pending;
}

// 未配置/未就绪时保持 false，入口不展示；与 /api/community/status 的语义一致。
export function useCommunityEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    void communityStatus().then((value) => {
      if (active) setEnabled(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return enabled;
}
