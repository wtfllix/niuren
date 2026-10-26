import { describe, expect, it, vi } from "vitest";
import { createRenderer } from "@/lib/merge-calf/browser/renderer";
import type { CalfPhysics } from "@/lib/merge-calf/physics/matter-adapter";
import type { Effects } from "@/lib/merge-calf/browser/effects";

function context() {
  const methods = { setTransform: vi.fn(), translate: vi.fn(), clearRect: vi.fn() };
  return new Proxy(methods, { get: (target, key) => target[key as keyof typeof target] ?? (() => {}) });
}

describe("combo board anchor", () => {
  it.each([
    { label: "asymmetric desktop columns", board: { left: 500, top: 160, width: 334, height: 501 }, overlay: { left: 0, top: 0, width: 1440, height: 1000 }, dpr: 1, offset: [-53, -89.5] },
    { label: "mobile", board: { left: 18, top: 110, width: 354, height: 531 }, overlay: { left: 0, top: 0, width: 390, height: 844 }, dpr: 2, offset: [0, -46.5] },
    { label: "scroll and overlay offsets", board: { left: 220, top: -60, width: 300, height: 450 }, overlay: { left: 10, top: 20, width: 1440, height: 900 }, dpr: 2, offset: [-360, -305] },
  ])("anchors to the board for $label", ({ board, overlay, dpr, offset }) => {
    const ctx = context(), comboCtx = context();
    const canvas = { width: board.width * dpr, height: board.height * dpr, getContext: () => ctx, getBoundingClientRect: () => board } as unknown as HTMLCanvasElement;
    const comboCanvas = { width: overlay.width * dpr, height: overlay.height * dpr, getContext: () => comboCtx, getBoundingClientRect: () => overlay } as unknown as HTMLCanvasElement;
    const drawCenteredCombo = vi.fn();
    const effects = { drawBack: vi.fn(), drawFront: vi.fn(), drawCenteredCombo } as unknown as Effects;
    const physics = { session: { snapshot: () => ({ status: "ended", warning: false }) }, bodies: new Map() } as unknown as CalfPhysics;
    createRenderer(canvas, physics, effects, comboCanvas).draw(240, false);
    expect(comboCtx.setTransform).toHaveBeenLastCalledWith(dpr, 0, 0, dpr, 0, 0);
    expect(comboCtx.translate).toHaveBeenCalledWith(...offset);
    expect(drawCenteredCombo.mock.calls[0][0]).toBe(comboCtx);
    expect(drawCenteredCombo.mock.calls[0].slice(1)).toEqual([overlay.width, overlay.height, board.width / 480]);
    expect(overlay.left + overlay.width / 2 + offset[0]).toBe(board.left + board.width / 2);
    expect(overlay.top + overlay.height / 2 + offset[1]).toBe(board.top + board.height / 2);
  });
});
