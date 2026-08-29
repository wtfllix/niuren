"use client";

import { useState } from "react";
import type { Video } from "@/lib/types";

export function BilibiliImporter({ onImported }: { onImported: (video: Video, reused: boolean) => void }) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const importVideo = async () => {
    if (!input.trim()) return setStatus({ type: "error", text: "请先粘贴 B站链接或 BV 号。" });
    setLoading(true);
    setStatus(null);
    try {
      const videoId = `video_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
      const response = await fetch("/api/manage/bilibili", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input, videoId }),
      });
      const result = await response.json() as { ok?: boolean; reused?: boolean; video?: Video; error?: string };
      if (!response.ok || !result.ok || !result.video) throw new Error(result.error ?? "自动读取失败。");
      onImported(result.video, Boolean(result.reused));
      setInput("");
      setStatus({ type: "success", text: result.reused ? `视频库已有“${result.video.title}”，已直接复用。` : `已解析“${result.video.title}”并写入视频库。` });
    } catch (error) {
      setStatus({ type: "error", text: error instanceof Error ? error.message : "自动读取失败。" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="manager-bilibili-importer">
      <div><strong>从 B站链接解析</strong><span>新视频会写入全局视频库；已有 BVID 会自动复用</span></div>
      <div className="manager-bilibili-import-row">
        <input value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !loading) void importVideo(); }} placeholder="粘贴 https://www.bilibili.com/video/BV..." maxLength={500} />
        <button type="button" onClick={() => void importVideo()} disabled={loading}>{loading ? "正在读取…" : "解析视频"}</button>
      </div>
      {status ? <p className={`is-${status.type}`} role="status">{status.text}</p> : null}
    </div>
  );
}
