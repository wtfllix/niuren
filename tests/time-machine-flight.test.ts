import { describe, it, expect } from "vitest";
import { flightPhaseAt, pilotPoseAt, pilotViewFor, flightDistanceAt, FLIGHT_READY_MS, FLIGHT_REVEAL_MS, PILOT_ASSETS } from "@/lib/time-machine-flight";
import { TIME_MACHINE_COUNTDOWN_MS } from "@/lib/timeline-time-machine";

describe("cow pilot flight storyboard", () => {
  it("switches each view at its own narrative boundary", () => {
    expect([0, 799, 800, 1899, 1900, 4399, 4400, 5399, 5400, 5999, 6000].map(flightPhaseAt)).toEqual([
      "startup", "startup", "accelerate", "accelerate", "tunnel", "tunnel", "arrival", "arrival", "reveal", "reveal", "ready",
    ]);
    expect(pilotViewFor("startup")).toBe("front");
    expect(pilotViewFor("accelerate")).toBe("fly");
    expect(pilotViewFor("tunnel")).toBe("back");
    expect(pilotViewFor("arrival")).toBe("front");
  });
  it("reserves the entire card entrance before the full countdown", () => {
    expect(FLIGHT_READY_MS - FLIGHT_REVEAL_MS).toBe(600);
    expect(TIME_MACHINE_COUNTDOWN_MS).toBe(3000);
    expect(flightPhaseAt(FLIGHT_REVEAL_MS + 599)).toBe("reveal");
  });
  it("moves the perspective camera continuously forward and stops at arrival", () => {
    let previous = 0;
    for (let i = 0; i <= 700; i++) {
      const distance = flightDistanceAt(i / 100);
      expect(distance).toBeGreaterThanOrEqual(previous);
      previous = distance;
    }
    expect(flightDistanceAt(.8)).toBe(0);
    expect(flightDistanceAt(1.9)).toBe(22);
    expect(flightDistanceAt(4.4)).toBe(122);
    expect(flightDistanceAt(5.4)).toBe(142);
    expect(flightDistanceAt(6)).toBe(142);
    expect(flightDistanceAt(40)).toBe(142);
    // Velocity is continuous across the acceleration/cruise/brake boundaries.
    const speed = (t: number) => (flightDistanceAt(t) - flightDistanceAt(t - .01)) / .01;
    expect(Math.abs(speed(1.91) - speed(1.89))).toBeLessThan(1);
    expect(Math.abs(speed(4.41) - speed(4.39))).toBeLessThan(1);
    expect(speed(5.39)).toBeLessThan(1);
    expect(speed(4.45)).toBeGreaterThan(speed(5.35));
  });
  it("uses the three delivered independent views", () => {
    expect(PILOT_ASSETS).toEqual(["front", "back", "fly"].map(view => `/images/time-machine/time-machine-${view}.webp`));
  });
  it("drives one continuous pilot pose from launch to the gate", () => {
    expect(pilotPoseAt(0).opacity).toBe(0);
    expect(pilotPoseAt(250).opacity).toBe(1);
    expect(pilotPoseAt(600).scale).toBe(1);
    expect(pilotPoseAt(FLIGHT_READY_MS).scale).toBe(.34);
    expect(pilotPoseAt(FLIGHT_READY_MS).opacity).toBe(0);
  });
  it("keeps the cow stable without jumps or full spins", () => {
    let previous = pilotPoseAt(0);
    for (let t = 16; t <= FLIGHT_READY_MS; t += 16) {
      const pose = pilotPoseAt(t);
      expect(pose.scale).toBeGreaterThanOrEqual(.34);
      expect(pose.scale).toBeLessThanOrEqual(1);
      expect(Math.abs(pose.x)).toBeLessThanOrEqual(2.5);
      expect(Math.abs(pose.rotate)).toBeLessThanOrEqual(8);
      expect(Math.abs(pose.scale - previous.scale)).toBeLessThan(.05);
      expect(Math.abs(pose.x - previous.x)).toBeLessThan(.3);
      previous = pose;
    }
    expect(pilotPoseAt(1450).x).not.toBe(pilotPoseAt(1800).x);
  });
});
