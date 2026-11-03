/** Original, unmodified WOFF2 files from Animal Island UI's pinned source.
 * Font licenses are SIL OFL 1.1, separate from the component library's MIT license.
 * No declaration or download occurs outside the lab. The recommended Island mode
 * loads on mount; the explicit Current baseline skips the request.
 */
export const ISLAND_FONT_FILES = [
  ...[500, 700, 900].map(weight => ({ family: "Niu Island Nunito", weight, file: `nunito-latin-${weight}-normal.woff2` })),
  ...[400, 500, 700].map(weight => ({ family: "Niu Island Noto", weight, file: `noto-sans-sc-chinese-simplified-${weight}-normal.woff2` })),
];

let pending: Promise<void> | undefined;
export function loadIslandFonts(): Promise<void> {
  if (pending) return pending;
  const faces = ISLAND_FONT_FILES.map(({ family, weight, file }) => new FontFace(family, `url("/design-lab/fonts/island-v1/${file}") format("woff2")`, { weight: String(weight), style: "normal", display: "swap" }));
  faces.forEach(face => document.fonts.add(face));
  pending = Promise.all(faces.map(face => face.load())).then(() => undefined).catch(error => {
    faces.forEach(face => document.fonts.delete(face));
    pending = undefined;
    throw error;
  });
  return pending;
}
