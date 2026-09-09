"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import type { GroupPrediction, PredictionGroup, PredictionTeam } from "@/lib/shanghai-prediction-types";

const posterWidth = 1086;
const posterHeight = 1448;
const templateUrl = "/images/shanghai-2026/summary-template.png";

const columns = [
  { logoX: 41, textX: 139, textWidth: 102 },
  { logoX: 307, textX: 405, textWidth: 102 },
  { logoX: 574, textX: 672, textWidth: 102 },
  { logoX: 840, textX: 938, textWidth: 102 },
] as const;

const rows = [
  { logoY: 746, textY: 796, nameY: 823, accent: "#f2d37e" },
  { logoY: 932, textY: 982, nameY: 1009, accent: "#f5f2e9" },
] as const;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Unable to load ${src}`));
    image.src = src;
  });
}

function drawFittedImage(context: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, size: number) {
  const maximum = size - 32;
  const scale = Math.min(maximum / image.naturalWidth, maximum / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  const backingSize = maximum + 10;
  const backingOffset = (size - backingSize) / 2;

  context.save();
  context.fillStyle = "rgba(255,255,255,.96)";
  context.beginPath();
  context.roundRect(x + backingOffset, y + backingOffset, backingSize, backingSize, 4);
  context.fill();
  context.drawImage(image, x + (size - width) / 2, y + (size - height) / 2, width, height);
  context.restore();
}

function drawFittedText(context: CanvasRenderingContext2D, value: string, x: number, y: number, maximumWidth: number, initialSize: number, color: string) {
  let size = initialSize;
  context.font = `800 ${size}px Arial, sans-serif`;
  while (size > 15 && context.measureText(value).width > maximumWidth) {
    size -= 1;
    context.font = `800 ${size}px Arial, sans-serif`;
  }
  context.fillStyle = color;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(value, x + maximumWidth / 2, y, maximumWidth);
}

function compactName(team: PredictionTeam) {
  return team.name.length > 17 ? team.name.slice(0, 16) + "…" : team.name;
}

function findTeam(group: PredictionGroup, prediction: GroupPrediction | undefined, field: "undefeatedTeamId" | "qualifiedTeamId") {
  if (!prediction) return null;
  return group.teams.find((team) => team.id === prediction[field]) ?? null;
}

export function ShanghaiPredictionSummaryPoster({ groups, predictions }: { groups: PredictionGroup[]; predictions: GroupPrediction[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function renderPoster() {
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) throw new Error("Canvas is unavailable");

      const template = await loadImage(templateUrl);
      if (cancelled) return;
      context.clearRect(0, 0, posterWidth, posterHeight);
      context.drawImage(template, 0, 0, posterWidth, posterHeight);

      for (const [groupIndex, group] of groups.slice(0, 4).entries()) {
        const prediction = predictions.find((item) => item.groupId === group.id);
        const teams = [
          findTeam(group, prediction, "undefeatedTeamId"),
          findTeam(group, prediction, "qualifiedTeamId"),
        ];

        for (const [rowIndex, team] of teams.entries()) {
          if (!team) continue;
          const column = columns[groupIndex];
          const row = rows[rowIndex];
          if (!column || !row) continue;

          if (team.logo) {
            try {
              const logo = await loadImage(team.logo);
              if (cancelled) return;
              drawFittedImage(context, logo, column.logoX, row.logoY, 88);
            } catch {
              // The team name remains visible if an individual logo is unavailable.
            }
          }

          drawFittedText(context, team.shortName, column.textX, row.textY, column.textWidth, 27, row.accent);
          drawFittedText(context, compactName(team), column.textX, row.nameY, column.textWidth, 14, "rgba(245,242,233,.72)");
        }
      }

      if (!cancelled) {
        setFailed(false);
        setReady(true);
      }
    }

    void renderPoster().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => { cancelled = true; };
  }, [groups, predictions]);

  function download() {
    const canvas = canvasRef.current;
    if (!canvas || !ready) return;
    const link = document.createElement("a");
    link.download = "champions-shanghai-2026-group-picks.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  return <div className="sh-summary-poster">
    <div className="sh-summary-poster-frame">
      <canvas
        ref={canvasRef}
        width={posterWidth}
        height={posterHeight}
        data-ready={ready ? "true" : "false"}
        aria-label="2026 上海冠军赛小组赛竞猜汇总图"
      >2026 上海冠军赛小组赛竞猜汇总图</canvas>
      {!ready && <span className={`sh-summary-poster-status${failed ? " is-error" : ""}`} role="status">
        {failed ? "汇总图生成失败" : "正在生成汇总图…"}
      </span>}
    </div>
    <div className="sh-summary-poster-actions">
      <span>{predictions.length === 4 ? "已生成完整竞猜图" : `已填入 ${predictions.length} / 4 组`}</span>
      <button type="button" disabled={!ready} onClick={download}><Download size={17} />保存汇总图</button>
    </div>
  </div>;
}
