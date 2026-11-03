/**
 * 生成 Brand V1 首页实际使用的字体子集。
 *
 * 设计依据：docs/DESIGN_LAB_TYPOGRAPHY_V1.md、docs/DESIGN_LAB_FINAL_ACCEPTANCE_V1.md。
 * 实验页的六个完整 WOFF2 共约 3.36 MiB，不进入根布局；本脚本只截取首页 Chrome
 * （导航、人数胶囊、签到、轮播标题与操作区）真实出现的字形，并为每种字重生成
 * 一条带 unicode-range 的 @font-face，未收录的字符自动回退到系统字体。
 *
 * 用法：
 *   npm run fonts:home
 *
 * 依赖：python3 + fonttools + brotli（提供 pyftsubset）。
 * 源文件沿用 public/design-lab/fonts/island-v1/ 下已许可的原始 WOFF2，
 * 不复制、不修改原始二进制。
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const sourceDir = path.join(root, "public/design-lab/fonts/island-v1");
const outDir = path.join(root, "public/fonts/island-home");
const cssFile = path.join(root, "app/home-brand-fonts.css");

/** 首页 Chrome 的渲染来源；新增可见文案时需要同步扩展此清单并重跑脚本。 */
const textSources = [
  "components/site-navigation.tsx",
  "components/home-checkin-pill.tsx",
  "components/visitor-banner.tsx",
  "components/moment-replay.tsx",
  "components/site-header.tsx",
  "app/page.tsx",
];
const jsonSources = [
  ["content/site-copy.json", (data) => [data.home, data.navigation, data.accessibility]],
  ["content/home-moments.json", (data) => data],
  ["content/people.json", (data) => data.map((person) => person.name)],
];

const CJK_RANGES = [
  [0x3000, 0x303f],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xf900, 0xfaff],
  [0xff00, 0xffef],
];
const LATIN_RANGES = [
  [0x0020, 0x007e],
  [0x00b7, 0x00b7],
  [0x2014, 0x2014],
  [0x2018, 0x201d],
  [0x2026, 0x2026],
  [0x2197, 0x2197],
];

const cjk = new Set();
const latin = new Set();

function collect(value) {
  if (typeof value === "string") {
    for (const char of value) {
      const cp = char.codePointAt(0);
      if (CJK_RANGES.some(([start, end]) => cp >= start && cp <= end)) cjk.add(cp);
      else if (LATIN_RANGES.some(([start, end]) => cp >= start && cp <= end)) latin.add(cp);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collect(item);
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) collect(item);
  }
}

for (const relative of textSources) collect(await readFile(path.join(root, relative), "utf8"));
for (const [relative, select] of jsonSources) {
  const data = JSON.parse(await readFile(path.join(root, relative), "utf8"));
  collect(select(data));
}

function toUnicodeRange(codepoints) {
  const sorted = [...codepoints].sort((a, b) => a - b);
  const parts = [];
  for (let index = 0; index < sorted.length; index += 1) {
    const start = sorted[index];
    let end = start;
    while (index + 1 < sorted.length && sorted[index + 1] === end + 1) {
      end = sorted[index + 1];
      index += 1;
    }
    parts.push(start === end ? `U+${start.toString(16).toUpperCase()}` : `U+${start.toString(16).toUpperCase()}-${end.toString(16).toUpperCase()}`);
  }
  return parts.join(", ");
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

const faces = [
  {
    family: "Niu Island Nunito",
    weight: 700,
    file: "nunito-latin-700.woff2",
    source: "nunito-latin-700-normal.woff2",
    codepoints: latin,
  },
  {
    family: "Niu Island Nunito",
    weight: 900,
    file: "nunito-latin-900.woff2",
    source: "nunito-latin-900-normal.woff2",
    codepoints: latin,
  },
  {
    family: "Niu Island Noto",
    weight: 700,
    file: "noto-sans-sc-700.woff2",
    source: "noto-sans-sc-chinese-simplified-700-normal.woff2",
    codepoints: cjk,
  },
];

await mkdir(outDir, { recursive: true });
const manifest = {
  generatedBy: "scripts/build-home-fonts.mjs",
  license: "SIL Open Font License 1.1",
  licenseNotice: [
    "public/design-lab/fonts/island-v1/Nunito-OFL.txt",
    "public/design-lab/fonts/island-v1/NotoSansSC-OFL.txt",
  ],
  sourceFiles: [
    "public/design-lab/fonts/island-v1/nunito-latin-700-normal.woff2",
    "public/design-lab/fonts/island-v1/nunito-latin-900-normal.woff2",
    "public/design-lab/fonts/island-v1/noto-sans-sc-chinese-simplified-700-normal.woff2",
  ],
  glyphCounts: { cjk: cjk.size, latin: latin.size },
  faces: [],
};

for (const face of faces) {
  const sourceFile = path.join(sourceDir, face.source);
  const outputFile = path.join(outDir, face.file);
  const unicodeRange = face.codepoints.size ? toUnicodeRange(face.codepoints) : "";
  const unicodeList = [...face.codepoints].sort((a, b) => a - b).map((cp) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`).join(",");
  execFileSync("pyftsubset", [
    sourceFile,
    `--unicodes=${unicodeList}`,
    "--flavor=woff2",
    "--layout-features=*",
    `--output-file=${outputFile}`,
  ], { stdio: ["ignore", "ignore", "pipe"] });

  const sourceBuffer = await readFile(sourceFile);
  const outputBuffer = await readFile(outputFile);
  manifest.faces.push({
    family: face.family,
    weight: face.weight,
    file: `/fonts/island-home/${face.file}`,
    source: path.relative(root, sourceFile),
    sourceBytes: sourceBuffer.length,
    sourceSha256: sha256(sourceBuffer),
    bytes: outputBuffer.length,
    sha256: sha256(outputBuffer),
    unicodeRange,
  });
}

const fontFaces = manifest.faces.map((face) => `@font-face {
  font-family: "${face.family}";
  src: url("${face.file}") format("woff2");
  font-weight: ${face.weight};
  font-style: normal;
  font-display: swap;
  unicode-range: ${face.unicodeRange};
}`).join("\n\n");

await writeFile(cssFile, `/* 由 scripts/build-home-fonts.mjs 生成，请勿手改。
 * Brand V1 首页字体子集：只声明实际使用字重与字形，未收录字符回退系统字体。
 * 修改文案后运行 npm run fonts:home。
 */
${fontFaces}
`);

await writeFile(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

const total = manifest.faces.reduce((sum, face) => sum + face.bytes, 0);
const original = manifest.faces.reduce((sum, face) => sum + face.sourceBytes, 0);
console.log(JSON.stringify({
  glyphs: manifest.glyphCounts,
  faces: manifest.faces.map((face) => ({ weight: face.weight, family: face.family, bytes: face.bytes, sourceBytes: face.sourceBytes })),
  totalBytes: total,
  sourceBytesIfFullFiles: original,
  saving: `${(100 - (total / original) * 100).toFixed(1)}%`,
}, null, 2));
