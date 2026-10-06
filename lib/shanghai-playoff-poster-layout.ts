export const TEMPLATE_VERSION = "v4";
export const POSTER_SIZE = { width: 941, height: 1672 } as const;

export type TeamVisualConfig = {
  logoScale?: number;
  logoPadding?: number;
  logoOffsetY?: number;
  textScale?: number;
  logoTint?: string;
};

// Visual compensation is data, not rendering logic. The renderer still trims
// transparent canvas and normalizes every unknown team using the slot defaults.
export const POSTER_TEAM_VISUAL_CONFIG: Readonly<Record<string, TeamVisualConfig>> = {
  edg: { logoScale: 1.08 },
  loud: { logoScale: 0.9 },
  tl: { logoScale: 0.92, logoOffsetY: -2 },
  fut: { logoScale: 0.9, logoOffsetY: 2 },
  nrg: { logoScale: 0.94, logoTint: "#003f3d" },
};

export type PosterSlot = {
  centerX: number;
  centerY: number;
  logoWidth: number;
  logoHeight: number;
  logoPadding: number;
  nameCenterY: number;
  nameMaxWidth: number;
  nameFontSize: number;
  nameMinFontSize: number;
  nameLineHeight: number;
  underlineY: number;
  underlineWidth: number;
};

export const POSTER_LAYOUT: {
  semifinalists: readonly PosterSlot[];
  finalists: readonly PosterSlot[];
  champion: PosterSlot;
} = {
  semifinalists: [
    { centerX: 158, centerY: 507, logoWidth: 116, logoHeight: 116, logoPadding: 9, nameCenterY: 617, nameMaxWidth: 170, nameFontSize: 25, nameMinFontSize: 19, nameLineHeight: 27, underlineY: 651, underlineWidth: 22 },
    { centerX: 365, centerY: 507, logoWidth: 116, logoHeight: 116, logoPadding: 9, nameCenterY: 617, nameMaxWidth: 170, nameFontSize: 25, nameMinFontSize: 19, nameLineHeight: 27, underlineY: 651, underlineWidth: 22 },
    { centerX: 571, centerY: 507, logoWidth: 116, logoHeight: 116, logoPadding: 9, nameCenterY: 617, nameMaxWidth: 170, nameFontSize: 25, nameMinFontSize: 19, nameLineHeight: 27, underlineY: 651, underlineWidth: 22 },
    { centerX: 780, centerY: 507, logoWidth: 116, logoHeight: 116, logoPadding: 9, nameCenterY: 617, nameMaxWidth: 170, nameFontSize: 25, nameMinFontSize: 19, nameLineHeight: 27, underlineY: 651, underlineWidth: 22 },
  ],
  finalists: [
    { centerX: 239, centerY: 850, logoWidth: 140, logoHeight: 140, logoPadding: 11, nameCenterY: 959, nameMaxWidth: 230, nameFontSize: 28, nameMinFontSize: 21, nameLineHeight: 30, underlineY: 989, underlineWidth: 27 },
    { centerX: 697, centerY: 850, logoWidth: 140, logoHeight: 140, logoPadding: 11, nameCenterY: 959, nameMaxWidth: 230, nameFontSize: 28, nameMinFontSize: 21, nameLineHeight: 30, underlineY: 989, underlineWidth: 27 },
  ],
  champion: { centerX: 470, centerY: 1248, logoWidth: 194, logoHeight: 194, logoPadding: 14, nameCenterY: 1416, nameMaxWidth: 360, nameFontSize: 36, nameMinFontSize: 27, nameLineHeight: 39, underlineY: 1463, underlineWidth: 42 },
};
