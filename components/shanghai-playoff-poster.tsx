"use client";

import { useRef, useState } from "react";
import { Download } from "lucide-react";
import { PlayoffTeamBadge } from "@/components/shanghai-playoff-team-badge";
import type { PredictionTeam } from "@/lib/shanghai-prediction-types";

export type PlayoffPosterData = {
  finalFour: PredictionTeam[];
  finalists: PredictionTeam[];
  champion: PredictionTeam | null;
};

export function PlayoffPredictionPoster({ data, onReturn }: { data: PlayoffPosterData; onReturn: () => void }) {
  const posterRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  async function savePoster() {
    if (exporting || !posterRef.current) return;
    setExporting(true);
    setExportError("");
    try {
      const poster = posterRef.current;
      await document.fonts.ready;
      await Promise.all([...poster.querySelectorAll("img")].map((image) => image.decode().catch(() => {})));
      const { toPng } = await import("html-to-image");
      const url = await toPng(poster, {
        width: 360,
        height: 640,
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: "#f8efda",
        style: { width: "360px", height: "640px", maxWidth: "none" },
      });
      const link = document.createElement("a");
      link.href = url;
      link.download = "2026-上海冠军赛-淘汰赛预测.png";
      link.click();
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : "海报保存失败，请稍后再试。");
    } finally {
      setExporting(false);
    }
  }

  return <section className="sh-playoff-poster-section" aria-label="分享海报预览">
    <header className="sh-playoff-poster-section-title"><div><p>SHARE POSTER</p><h3>分享海报预览</h3></div></header>
    <div className="sh-playoff-poster" ref={posterRef} data-poster-preview>
      <header><small>VALORANT CHAMPIONS SHANGHAI</small><strong>2026 上海冠军赛</strong><span>我的淘汰赛预测</span></header>
      <div className="sh-playoff-poster-results">
        <section><h4>最终四强</h4><ul className="is-final-four">{Array.from({ length: 4 }, (_, index) => <PlayoffTeamBadge key={index} team={data.finalFour[index]} tier="final-four" />)}</ul></section>
        <section><h4>总决赛</h4><div className="sh-playoff-poster-final"><ul className="is-finalist"><PlayoffTeamBadge team={data.finalists[0]} tier="finalist" /><PlayoffTeamBadge team={data.finalists[1]} tier="finalist" /></ul><b aria-hidden="true">VS</b></div></section>
        <section className="is-champion"><h4>预测冠军</h4><ul><PlayoffTeamBadge team={data.champion ?? undefined} tier="champion" /></ul></section>
      </div>
      <footer>三千牛棚 <span>NIU123.NET</span></footer>
    </div>
    <div className="sh-playoff-poster-actions">
      <button type="button" onClick={() => void savePoster()} disabled={exporting}><Download size={16} />{exporting ? "正在生成海报…" : "保存分享海报"}</button>
      <button type="button" className="is-secondary" onClick={onReturn}>返回对阵预测</button>
      {exportError && <p role="alert">{exportError}</p>}
    </div>
  </section>;
}
