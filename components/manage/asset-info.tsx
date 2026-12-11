"use client";

import { useEffect, useState } from "react";

type MediaInfo = {
  exists: boolean;
  width?: number;
  height?: number;
  format?: string;
  bytes?: number;
  error?: string;
};

export function AssetInfo({ path }: { path: string }) {
  const [loaded, setLoaded] = useState<{ path: string; info: MediaInfo } | null>(null);
  const invalidPath = !path.startsWith("/images/");

  useEffect(() => {
    if (invalidPath) return;
    const controller = new AbortController();
    void fetch(`/api/manage/media-info?path=${encodeURIComponent(path)}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as MediaInfo & { ok?: boolean; error?: string };
        if (!response.ok || !result.ok) throw new Error(result.error ?? "无法读取图片信息");
        setLoaded({ path, info: result });
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLoaded({ path, info: { exists: false, error: error instanceof Error ? error.message : "无法读取图片信息" } });
      });
    return () => controller.abort();
  }, [invalidPath, path]);

  if (invalidPath) return <small className="manage-asset-info is-missing">尚未配置图片</small>;
  const info = loaded?.path === path ? loaded.info : null;
  if (!info) return <small className="manage-asset-info">正在检查图片…</small>;
  if (!info.exists) return <small className="manage-asset-info is-missing">{info.error ?? "图片文件不存在"}</small>;
  const size = info.bytes ? info.bytes >= 1024 * 1024 ? `${(info.bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(info.bytes / 1024))} KB` : "大小未知";
  return <small className="manage-asset-info">{info.width} × {info.height}px · {info.format?.toUpperCase()} · {size}</small>;
}
