import { describe, expect, it } from "vitest";
import {
  AUDIO_ROUTE_BASES,
  getAudioRouteOrder,
  getAudioSource,
} from "@/lib/audio-sources";
import { getMediaSource } from "@/lib/media-sources";

describe("audio source failover", () => {
  it("uses DeepEdge, Moack, then the same-origin server", () => {
    expect(AUDIO_ROUTE_BASES).toEqual([
      "https://audio-axis-b.niu123.net",
      "https://audio-axis-c.niu123.net",
      "",
    ]);
    expect(getAudioRouteOrder(0)).toEqual([0, 1, 2]);
  });

  it("keeps a working fallback sticky for the rest of the session", () => {
    expect(getAudioRouteOrder(1)).toEqual([1, 2]);
    expect(getAudioRouteOrder(2)).toEqual([2]);
    expect(getAudioRouteOrder(99)).toEqual([0, 1, 2]);
  });

  it("builds encoded edge URLs while preserving the same-origin path", () => {
    const path = "/audio/下雨了-mt5dqxxl.mp3";
    expect(getAudioSource(path, 0)).toBe(
      "https://audio-axis-b.niu123.net/audio/%E4%B8%8B%E9%9B%A8%E4%BA%86-mt5dqxxl.mp3",
    );
    expect(getAudioSource(path, 2)).toBe(path);
  });

  it("uses the same route builder for homepage videos", () => {
    expect(getMediaSource("/videos/home/yamzzi.mp4", 0)).toBe(
      "https://audio-axis-b.niu123.net/videos/home/yamzzi.mp4",
    );
    expect(getMediaSource("/videos/home/yamzzi.mp4", 2)).toBe("/videos/home/yamzzi.mp4");
  });
});
