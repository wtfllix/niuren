import catalog from "@/data/merge-calf/characters.json";

export type CharacterEntry = { level: number; name: string; image: string };

export const CHARACTER_LEVELS: readonly CharacterEntry[] = catalog.levels;
export const CHARACTER_LEVEL_MAP = new Map(CHARACTER_LEVELS.map((entry) => [entry.level, entry]));

class CharacterBank {
  private readonly images = new Map<number, HTMLImageElement>();

  constructor() {
    if (typeof window === "undefined" || typeof Image === "undefined") return;
    for (const entry of CHARACTER_LEVELS) {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => { if (image.naturalWidth > 0) this.images.set(entry.level, image); };
      image.src = entry.image;
    }
  }

  get(level: number): HTMLImageElement | null {
    return this.images.get(level) ?? null;
  }
}

let shared: CharacterBank | null = null;

export function getCharacterBank(): CharacterBank | null {
  if (typeof window === "undefined") return null;
  shared ??= new CharacterBank();
  return shared;
}
