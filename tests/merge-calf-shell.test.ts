import { describe, expect, it, vi } from "vitest";
import { releaseAudio } from "@/lib/music-playback";
import { Effects } from "@/lib/merge-calf/browser/effects";

describe("route audio ownership", () => {
  it("pauses before releasing a detached source and resets loading", () => {
    const calls: string[] = [];
    const audio = { pause: () => calls.push("pause"), removeAttribute: (name: string) => calls.push(`remove:${name}`), load: () => calls.push("load") };
    releaseAudio(audio as unknown as HTMLAudioElement); expect(calls).toEqual(["pause", "remove:src", "load"]);
    expect(() => releaseAudio(null)).not.toThrow();
  });
});
describe("viewport combo", () => {
  it("anchors the existing combo artwork at viewport centre at the board display scale", () => {
    const methods = new Map<string, ReturnType<typeof vi.fn>>();
    const ctx = new Proxy({}, { get: (_target, name: string) => { if (!methods.has(name)) methods.set(name, vi.fn()); return methods.get(name); } }) as CanvasRenderingContext2D;
    const effects = new Effects(); effects.update(20);
    effects.drawCenteredCombo(ctx, 1440, 900, .7);
    expect(methods.get("translate")?.mock.calls).toEqual([[720, 450], [-240, -360]]);
    expect(methods.get("scale")).toHaveBeenCalledWith(.7, .7);
    effects.setEnabled(false); methods.get("translate")?.mockClear(); effects.drawCenteredCombo(ctx, 320, 568, .5);
    expect(methods.get("translate")).not.toHaveBeenCalled();
  });
});
