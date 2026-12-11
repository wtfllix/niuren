export const JOURNEY_AMBIENT_PRESETS = {
  default: {
    label: "通用环境",
    particleColor: "#f7d99a",
    particleCount: 6,
    mobileParticleCount: 3,
    duration: 14,
    light: false,
  },
  "city-night": {
    label: "城市夜景",
    particleColor: "#f6c978",
    particleCount: 7,
    mobileParticleCount: 3,
    duration: 12,
    light: true,
  },
  none: {
    label: "静态场景",
    particleColor: "transparent",
    particleCount: 0,
    mobileParticleCount: 0,
    duration: 0,
    light: false,
  },
} as const;

export type JourneyAmbientPreset = keyof typeof JOURNEY_AMBIENT_PRESETS;

export function resolveJourneyAmbientPreset(value: string | undefined): JourneyAmbientPreset {
  if (value && value in JOURNEY_AMBIENT_PRESETS) return value as JourneyAmbientPreset;
  return "default";
}

export function getJourneyAmbientConfig(
  preset: string | undefined,
  intensity = 1,
) {
  const id = resolveJourneyAmbientPreset(preset);
  const config = JOURNEY_AMBIENT_PRESETS[id];
  return {
    id,
    ...config,
    intensity: Math.min(1, Math.max(0, Number.isFinite(intensity) ? intensity : 1)),
  };
}
