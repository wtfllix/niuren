import { BOMB_RULES, LEVEL_COLORS, radiusFor, RULES } from "../core/rules";
import type { CalfPhysics } from "../physics/matter-adapter";
import type { Effects } from "./effects";
import { getCharacterBank } from "./characters";

type Squash = { angle: number; amount: number } | null;

export function createRenderer(canvas: HTMLCanvasElement, physics: CalfPhysics, effects: Effects, comboCanvas?: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  const comboCtx = comboCanvas?.getContext("2d");
  const characters = getCharacterBank();
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, canvas.getBoundingClientRect().width);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(width * RULES.height / RULES.width * dpr);
    if (comboCanvas) { const rect = comboCanvas.getBoundingClientRect(); comboCanvas.width = Math.round(rect.width * dpr); comboCanvas.height = Math.round(rect.height * dpr); }
  }
  function ball(x: number, y: number, level: number, angle = 0, alpha = 1, squash: Squash = null, spawn = 1) {
    const r = radiusFor(level, physics.session.profile);
    const character = characters?.get(level) ?? null;
    ctx!.save(); ctx!.globalAlpha = alpha; ctx!.translate(x, y);
    // Visual-only squash: the Matter body and its radius never change.
    if (squash && squash.amount > 0.001) {
      ctx!.rotate(squash.angle);
      ctx!.scale(1 - squash.amount, 1 + squash.amount * 0.45);
      ctx!.rotate(-squash.angle);
    }
    if (spawn !== 1) ctx!.scale(spawn, spawn);
    if (character) {
      // Character art stays upright; only squash/spawn transforms apply.
      ctx!.drawImage(character, -r, -r, r * 2, r * 2);
    } else {
      ctx!.rotate(angle);
      ctx!.beginPath(); ctx!.arc(0, 0, r, 0, Math.PI * 2);
      ctx!.fillStyle = LEVEL_COLORS[level - 1]; ctx!.fill();
      ctx!.lineWidth = 2; ctx!.strokeStyle = "#344e68"; ctx!.stroke();
      ctx!.beginPath(); ctx!.arc(-r * .24, -r * .27, r * .19, 0, Math.PI * 2);
      ctx!.fillStyle = "#ffffff55"; ctx!.fill();
      ctx!.fillStyle = "#29445e"; ctx!.font = `700 ${Math.max(15, r * .65)}px system-ui, sans-serif`;
      ctx!.textAlign = "center"; ctx!.textBaseline = "middle"; ctx!.fillText(String(level), 0, 1);
    }
    ctx!.restore();
  }
  function bomb(x: number, y: number, angle = 0, alpha = 1) {
    const r = BOMB_RULES.radius;
    ctx!.save(); ctx!.globalAlpha = alpha; ctx!.translate(x, y); ctx!.rotate(angle);
    ctx!.strokeStyle = "#b67d41"; ctx!.lineWidth = 3; ctx!.lineCap = "round";
    ctx!.beginPath(); ctx!.moveTo(r * .35, -r * .8); ctx!.quadraticCurveTo(r * .3, -r * 1.5, r * .85, -r * 1.35); ctx!.stroke();
    ctx!.fillStyle = "#f4be59"; ctx!.beginPath(); ctx!.arc(r * .85, -r * 1.35, 3, 0, Math.PI * 2); ctx!.fill();
    ctx!.fillStyle = "#34465b"; ctx!.strokeStyle = "#18293b"; ctx!.lineWidth = 2;
    ctx!.beginPath(); ctx!.arc(0, 0, r, 0, Math.PI * 2); ctx!.fill(); ctx!.stroke();
    ctx!.fillStyle = "#ffffff40"; ctx!.beginPath(); ctx!.arc(-r * .3, -r * .35, r * .22, 0, Math.PI * 2); ctx!.fill();
    ctx!.fillStyle = "#ffe0a1"; ctx!.font = "bold 20px system-ui"; ctx!.textAlign = "center"; ctx!.textBaseline = "middle"; ctx!.fillText("!", 1, 2);
    ctx!.restore();
  }
  return { resize, draw: (aim: number, aimVisible: boolean) => {
    ctx.setTransform(canvas.width / RULES.width, 0, 0, canvas.height / RULES.height, 0, 0);
    ctx.fillStyle = "#fffdf8"; ctx.fillRect(0, 0, RULES.width, RULES.height);
    ctx.fillStyle = "#efb36d";
    ctx.fillRect(0, 0, RULES.wall, RULES.height); ctx.fillRect(RULES.width - RULES.wall, 0, RULES.wall, RULES.height);
    ctx.fillRect(0, RULES.height - 3, RULES.width, 3);
    const hud = physics.session.snapshot();
    ctx.strokeStyle = hud.warning ? "#d95e50" : "#df9b9380"; ctx.lineWidth = hud.warning ? 3 : 1.5;
    ctx.setLineDash([7, 7]); ctx.beginPath(); ctx.moveTo(RULES.wall, RULES.failY); ctx.lineTo(RULES.width - RULES.wall, RULES.failY); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = "#b37f79"; ctx.font = "14px system-ui, sans-serif"; ctx.textAlign = "left"; ctx.fillText("警戒线", 20, RULES.failY + 22);

    effects.drawBack(ctx);
    for (const [id, body] of physics.bodies) {
      ball(body.position.x, body.position.y, physics.session.pieces.get(id)!.level, body.angle, 1,
        effects.squash(id, physics.session.frame), effects.spawnScale(id, physics.session.frame));
    }
    if (physics.bombBody) {
      const body = physics.bombBody;
      bomb(body.position.x, body.position.y, body.angle);
    }
    if (hud.status !== "ended") {
      if (aimVisible) {
        ctx.strokeStyle = "#6888a040"; ctx.setLineDash([4, 7]); ctx.beginPath(); ctx.moveTo(aim, RULES.spawnY); ctx.lineTo(aim, RULES.height); ctx.stroke(); ctx.setLineDash([]);
      }
      if (hud.clear.armed) bomb(aim, RULES.spawnY, 0, .85);
      else ball(aim, RULES.spawnY, hud.current, 0, .65);
    }
    effects.drawFront(ctx, !comboCtx);
    if (comboCanvas && comboCtx) {
      const rect = comboCanvas.getBoundingClientRect();
      comboCtx.setTransform(1, 0, 0, 1, 0, 0); comboCtx.clearRect(0, 0, comboCanvas.width, comboCanvas.height);
      if (rect.width > 0 && rect.height > 0) {
        const board = canvas.getBoundingClientRect();
        comboCtx.setTransform(comboCanvas.width / rect.width, 0, 0, comboCanvas.height / rect.height, 0, 0);
        // Keep the unclipped viewport overlay, but anchor the badge to the
        // board's center instead of the viewport (desktop sidebars differ).
        comboCtx.translate(board.left - rect.left + (board.width - rect.width) / 2,
          board.top - rect.top + (board.height - rect.height) / 2);
        effects.drawCenteredCombo(comboCtx, rect.width, rect.height, board.width / RULES.width);
      }
    }
  } };
}
