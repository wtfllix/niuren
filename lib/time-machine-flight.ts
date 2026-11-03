export type FlightPhase = "loading" | "startup" | "accelerate" | "tunnel" | "arrival" | "reveal" | "ready";

// Single source of truth for the whole journey. The card is revealed at
// 5.4s and the 3s countdown starts at 6.0s.
export const FLIGHT_TIMING = {
  startup: 800,
  accelerate: 1900,
  tunnel: 4400,
  arrival: 5400,
  reveal: 6000,
} as const;
export const FLIGHT_REVEAL_MS = FLIGHT_TIMING.arrival;
export const FLIGHT_READY_MS = FLIGHT_TIMING.reveal;
export const FLIGHT_ARRIVAL_MS = FLIGHT_TIMING.arrival;
export const PILOT_ASSETS = ["front", "back", "fly"].map((view) => `/images/time-machine/time-machine-${view}.webp`);

export function flightPhaseAt(elapsed: number): Exclude<FlightPhase, "loading"> {
  if (elapsed < FLIGHT_TIMING.startup) return "startup";
  if (elapsed < FLIGHT_TIMING.accelerate) return "accelerate";
  if (elapsed < FLIGHT_TIMING.tunnel) return "tunnel";
  if (elapsed < FLIGHT_TIMING.arrival) return "arrival";
  if (elapsed < FLIGHT_TIMING.reveal) return "reveal";
  return "ready";
}

export function pilotViewFor(phase: FlightPhase) {
  if (phase === "accelerate") return "fly";
  if (phase === "tunnel") return "back";
  return "front";
}

// Distance along the real 3D tunnel. The pieces share their boundary
// velocity (40 units/s), so acceleration, cruise and the 1s stop are smooth.
export function flightDistanceAt(seconds: number) {
  const t = Math.max(0, seconds);
  const start = FLIGHT_TIMING.startup / 1000;
  const cruise = FLIGHT_TIMING.accelerate / 1000;
  const brake = FLIGHT_TIMING.tunnel / 1000;
  const stop = FLIGHT_TIMING.arrival / 1000;
  if (t < start) return 0;
  if (t < cruise) return 22 * ((t - start) / (cruise - start)) ** 2;
  if (t < brake) return 22 + 40 * (t - cruise);
  if (t < stop) {
    const u = t - brake;
    const duration = stop - brake;
    return 122 + 40 * u - (40 / (2 * duration)) * u * u;
  }
  return 142;
}

export type PilotPose = { x: number; y: number; scale: number; rotate: number; opacity: number };

type PilotKey = PilotPose & { t: number };

// One continuous pose timeline shared with the phase clock. Values are in
// viewport units so the same motion works on every screen size.
const PILOT_KEYS: PilotKey[] = [
  { t: 0, x: 0, y: 7, scale: .78, rotate: .5, opacity: 0 },
  { t: 250, x: 0, y: 0, scale: 1, rotate: -1.4, opacity: 1 },
  { t: FLIGHT_TIMING.startup, x: 0, y: -.4, scale: 1, rotate: -2, opacity: 1 },
  { t: 1200, x: 1.2, y: -1.6, scale: .93, rotate: -7, opacity: 1 },
  { t: FLIGHT_TIMING.accelerate, x: 1.6, y: -1.8, scale: .87, rotate: -5, opacity: 1 },
  { t: 2550, x: -1.4, y: -2.4, scale: .84, rotate: 3.4, opacity: 1 },
  { t: 3000, x: -2.4, y: -2.2, scale: .82, rotate: 5.8, opacity: 1 },
  { t: 3450, x: 1.3, y: -2.6, scale: .81, rotate: -3.2, opacity: 1 },
  { t: 4000, x: .4, y: -2.2, scale: .8, rotate: 1.4, opacity: 1 },
  { t: FLIGHT_TIMING.tunnel, x: 0, y: -2.4, scale: .8, rotate: 0, opacity: 1 },
  { t: 4800, x: 0, y: -1.2, scale: .85, rotate: 0, opacity: 1 },
  { t: FLIGHT_TIMING.arrival, x: 0, y: -1.8, scale: .86, rotate: 0, opacity: 1 },
  { t: 5700, x: 0, y: -3.6, scale: .6, rotate: 0, opacity: .8 },
  { t: FLIGHT_READY_MS, x: 0, y: -7, scale: .34, rotate: 0, opacity: 0 },
];

export function pilotPoseAt(elapsed: number): PilotPose {
  const t = Math.max(0, Math.min(FLIGHT_READY_MS, Number.isFinite(elapsed) ? elapsed : 0));
  for (let index = 1; index < PILOT_KEYS.length; index += 1) {
    if (t > PILOT_KEYS[index].t) continue;
    const from = PILOT_KEYS[index - 1];
    const to = PILOT_KEYS[index];
    const raw = to.t === from.t ? 1 : (t - from.t) / (to.t - from.t);
    const ease = raw * raw * (3 - 2 * raw);
    const mix = (a: number, b: number) => a + (b - a) * ease;
    return {
      x: mix(from.x, to.x),
      y: mix(from.y, to.y),
      scale: mix(from.scale, to.scale),
      rotate: mix(from.rotate, to.rotate),
      opacity: mix(from.opacity, to.opacity),
    };
  }
  const last = PILOT_KEYS[PILOT_KEYS.length - 1];
  return { x: last.x, y: last.y, scale: last.scale, rotate: last.rotate, opacity: last.opacity };
}
