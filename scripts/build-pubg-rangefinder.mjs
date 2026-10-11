import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

// Isolated upstream build; the website deploys the checked-in static output.
const upstreamCommit = "4fe24cedef4ce64e5d9e5a161c90db04a3ac1dc0";
const archiveSha256 = "569944e989550cdb7264407f95df8b87b2bfed8a50e110341c73fe518f76adc7";
const root = fileURLToPath(new URL("../", import.meta.url));
const base = "/pubg/rangefinder/";
const output = path.join(root, "public", base);
const scratch = await mkdtemp(path.join(tmpdir(), "niuren-rangefinder-"));

async function replaceIn(file, before, after) {
  const contents = await readFile(file, "utf8");
  if (!contents.includes(before)) throw new Error(`Upstream patch no longer matches: ${file}`);
  await writeFile(file, contents.replaceAll(before, after));
}

try {
  const allArgs = process.argv.slice(2);
  const reuseImages = allArgs.includes("--reuse-images");
  const args = allArgs.filter((arg) => arg !== "--reuse-images");
  if (args.length && (args.length !== 2 || args[0] !== "--archive")) {
    throw new Error("Usage: node scripts/build-pubg-rangefinder.mjs [--archive path] [--reuse-images]");
  }
  const archive = args.length ? path.resolve(args[1]) : path.join(scratch, "upstream.tar.gz");
  if (!args.length) {
    execFileSync("curl", ["-sS", "--fail", "--location", "--output", archive,
      `https://codeload.github.com/m208/rangefinder/tar.gz/${upstreamCommit}`], { stdio: "inherit" });
  }
  const digest = createHash("sha256").update(await readFile(archive)).digest("hex");
  if (digest !== archiveSha256) throw new Error("Upstream archive checksum mismatch");
  execFileSync("tar", ["-xzf", archive, "-C", scratch], { stdio: "inherit" });
  const source = path.join(scratch, `rangefinder-${upstreamCommit}`, "vue-rangefinder");
  await replaceIn(path.join(source, "vite.config.ts"), "defineConfig({", `defineConfig({\n  base: '${base}',`);

  // Hash routing keeps all seven maps and reloads within the static entry file.
  const router = path.join(source, "src/components/router/router.ts");
  await replaceIn(router, "createWebHistory", "createWebHashHistory");
  const html = path.join(source, "index.html");
  await replaceIn(html, 'lang="en"', 'lang="zh-CN"');
  await replaceIn(html, "<title>Vite App</title>", "<title>PUBG 迫击炮测距｜牛棚</title>");
  await replaceIn(html, 'href="/favicon.ico"', `href="${base}favicon.ico"`);

  // Preserve image dimensions: upstream distances and grids use image pixels.
  // Only change encoding, reducing domestic download size without changing scale.
  const imageDir = path.join(source, "src/assets/img");
  const converted = [];
  const previous = reuseImages ? JSON.parse(await readFile(path.join(output, "upstream.json"), "utf8")) : null;
  if (previous && previous.commit !== upstreamCommit) throw new Error("Cannot reuse images from another upstream version");
  const hostedAssets = reuseImages ? await readdir(path.join(output, "assets")) : [];
  for (const folder of [imageDir, path.join(imageDir, "maps"), path.join(imageDir, "maps/thumbs")]) {
    for (const file of (await readdir(folder)).sort()) {
      if (!file.endsWith(".jpg")) continue;
      const input = path.join(folder, file);
      const target = input.replace(/\.jpg$/, ".webp");
      const before = await sharp(input).metadata();
      if (reuseImages) {
        const recorded = previous.images.find((image) => image.name === file);
        const candidates = hostedAssets.filter((asset) => asset.startsWith(`${file.slice(0, -4)}-`) && asset.endsWith(".webp"));
        let cached = null;
        for (const candidate of candidates) {
          const cachedFile = path.join(output, "assets", candidate);
          if ((await stat(cachedFile)).size === recorded?.hostedBytes) cached = cachedFile;
        }
        if (!cached) throw new Error(`No verified hosted image to reuse: ${file}`);
        await cp(cached, target);
      } else {
        await sharp(input).webp({ quality: 60 }).toFile(target);
      }
      const after = await sharp(target).metadata();
      if (before.width !== after.width || before.height !== after.height) {
        throw new Error(`Map dimensions changed: ${file}`);
      }
      converted.push({ name: file, width: before.width, height: before.height,
        originalBytes: (await stat(input)).size, hostedBytes: (await stat(target)).size });
      console.log(`${reuseImages ? "Reused" : "Converted"} ${file} (${before.width} × ${before.height})`);
    }
  }
  // Localized UI/UX layer. These files replace their upstream counterparts whole.
  // Map keys, routes, images, grids and the measuring canvas all stay upstream.
  await cp(path.join(root, "scripts/pubg-rangefinder/src"), path.join(source, "src"), { recursive: true, force: true });
  await replaceIn(path.join(source, "src/assets/main.css"), '@import "./base.css";', '@import "./base.css";\n@import "./layout.css";');

  execFileSync("npm", ["ci", "--no-audit", "--no-fund", "--fetch-retries=0", "--fetch-timeout=30000"], { cwd: source, stdio: "inherit" });
  execFileSync("npm", ["run", "build"], { cwd: source, stdio: "inherit" });

  await mkdir(output, { recursive: true });
  // Retain previously fingerprinted assets so already-open tabs keep working.
  await cp(path.join(source, "dist"), output, { recursive: true });
  // Upstream SVGs and Vite's HTML may contain trailing whitespace. Normalize
  // these text artifacts so release checks also pass after a fresh rebuild.
  const textArtifacts = ["index.html", ...(await readdir(path.join(output, "assets")))
    .filter((file) => file.endsWith(".svg")).map((file) => `assets/${file}`)];
  for (const file of textArtifacts) {
    const target = path.join(output, file);
    const contents = await readFile(target, "utf8");
    await writeFile(target, contents.replace(/[ \t]+$/gm, ""));
  }
  await writeFile(path.join(output, "upstream.json"), `${JSON.stringify({
    repository: "https://github.com/m208/rangefinder",
    commit: upstreamCommit,
    archiveSha256,
    upstreamLicense: null,
    changes: [
      "same-origin asset base",
      "hash routing",
      "WebP encoding at original dimensions",
      "Chinese display names while English route keys stay unchanged",
      "viewport home grid showing all seven maps without scrolling",
      "on-canvas help panel, unified zoom toolbar and first-run hint",
    ],
    images: converted,
  }, null, 2)}\n`);
  console.log(`Rangefinder static files ready: ${output}`);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
