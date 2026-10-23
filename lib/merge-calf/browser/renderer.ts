import { LEVEL_COLORS, radiusFor, RULES } from "../core/rules";
import type { CalfPhysics } from "../physics/matter-adapter";

export function createRenderer(canvas: HTMLCanvasElement, physics: CalfPhysics) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, canvas.getBoundingClientRect().width);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(width * RULES.height / RULES.width * dpr);
  }
  function ball(x: number, y: number, level: number, angle = 0, alpha = 1) {
    const r = radiusFor(level);
    ctx!.save(); ctx!.translate(x, y); ctx!.rotate(angle); ctx!.globalAlpha = alpha;
    ctx!.beginPath(); ctx!.arc(0, 0, r, 0, Math.PI * 2);
    ctx!.fillStyle = LEVEL_COLORS[level - 1]; ctx!.fill();
    ctx!.lineWidth = 2; ctx!.strokeStyle = "#344e68"; ctx!.stroke();
    ctx!.beginPath(); ctx!.arc(-r * .24, -r * .27, r * .19, 0, Math.PI * 2);
    ctx!.fillStyle = "#ffffff55"; ctx!.fill();
    ctx!.fillStyle = "#29445e"; ctx!.font = `700 ${Math.max(15, r * .65)}px system-ui, sans-serif`;
    ctx!.textAlign = "center"; ctx!.textBaseline = "middle"; ctx!.fillText(String(level), 0, 1);
    ctx!.restore();
  }
  return { resize, draw: (aim: number) => {
    ctx.setTransform(canvas.width / RULES.width, 0, 0, canvas.height / RULES.height, 0, 0);
    ctx.fillStyle = "#fffdf8"; ctx.fillRect(0, 0, RULES.width, RULES.height);
    ctx.fillStyle = "#d6e3eb";
    ctx.fillRect(0, 0, RULES.wall, RULES.height); ctx.fillRect(RULES.width - RULES.wall, 0, RULES.wall, RULES.height);
    ctx.fillRect(0, RULES.height - 3, RULES.width, 3);
    const hud = physics.session.snapshot();
    ctx.strokeStyle = hud.warning ? "#d95e50" : "#df9b9380"; ctx.lineWidth = hud.warning ? 3 : 1.5;
    ctx.setLineDash([7, 7]); ctx.beginPath(); ctx.moveTo(RULES.wall, RULES.failY); ctx.lineTo(RULES.width - RULES.wall, RULES.failY); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = "#b37f79"; ctx.font = "14px system-ui, sans-serif"; ctx.textAlign = "left"; ctx.fillText("警戒线", 20, RULES.failY + 22);
    for (const [id, body] of physics.bodies) ball(body.position.x, body.position.y, physics.session.pieces.get(id)!.level, body.angle);
    if (hud.status !== "ended") {
      ctx.strokeStyle = "#6888a033"; ctx.setLineDash([4, 7]); ctx.beginPath(); ctx.moveTo(aim, RULES.spawnY); ctx.lineTo(aim, RULES.height); ctx.stroke(); ctx.setLineDash([]);
      ball(aim, RULES.spawnY, hud.current, 0, .65);
    }
  } };
}
