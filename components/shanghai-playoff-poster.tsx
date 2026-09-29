"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Download, RefreshCw } from "lucide-react";

const posterEndpoint = "/api/v1/tournaments/shanghai-2026/playoffs/share-poster?predictionId=me";

export function PlayoffPredictionPoster({ onReturn }: { onReturn: () => void }) {
  const [posterUrl, setPosterUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [requestVersion, setRequestVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    fetch(posterEndpoint, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || "海报暂时无法生成。");
      }
      const blob = await response.blob();
      if (blob.type !== "image/png") throw new Error("海报响应格式无效。");
      objectUrl = URL.createObjectURL(blob);
      setPosterUrl(objectUrl);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      setPosterUrl("");
      setError(cause instanceof Error ? cause.message : "海报暂时无法生成。");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [requestVersion]);

  function savePoster() {
    if (!posterUrl) return;
    const link = document.createElement("a");
    link.href = posterUrl;
    link.download = "2026-上海冠军赛-淘汰赛预测.png";
    link.click();
  }

  function retry() {
    setLoading(true);
    setError("");
    setRequestVersion((value) => value + 1);
  }

  return <section className="sh-playoff-poster-section" aria-label="分享海报预览">
    <header className="sh-playoff-poster-section-title"><div><p>SHARE POSTER</p><h3>分享海报预览</h3></div></header>
    <div className="sh-playoff-poster-preview" data-poster-preview>
      {posterUrl
        ? <Image src={posterUrl} width={941} height={1672} unoptimized alt="我的上海冠军赛淘汰赛预测分享海报" />
        : <div role="status">{loading ? "正在生成海报…" : "海报预览加载失败"}</div>}
    </div>
    <div className="sh-playoff-poster-actions">
      {error
        ? <button type="button" onClick={retry}><RefreshCw size={16} />重新生成</button>
        : <button type="button" onClick={savePoster} disabled={!posterUrl || loading}><Download size={16} />{loading ? "正在生成海报…" : "保存分享海报"}</button>}
      <button type="button" className="is-secondary" onClick={onReturn}>返回对阵预测</button>
      {error && <p role="alert">{error}</p>}
    </div>
  </section>;
}
