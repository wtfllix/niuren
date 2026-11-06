// Deterministic format/size conversion of existing official assets; no character redraw.
import sharp from 'sharp';
import { mkdir, readFile, writeFile, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, 'deploy/community/brand/assets');
await mkdir(out, { recursive: true });
const sources = { logo: 'deploy/community/brand/source-logo.png', avatar: 'public/images/say-note-cow.png', icon: 'deploy/community/brand/source-icon-square.png' };
await mkdir(path.join(out, 'originals'), { recursive: true });
for (const [role, file] of Object.entries(sources)) await cp(path.join(root, file), path.join(out, 'originals', role + '.png'));
await sharp(path.join(root, sources.logo)).resize({ width: 640, withoutEnlargement: true }).png().toFile(path.join(out, 'brand-logo.png'));
await sharp(path.join(root, sources.avatar)).trim().resize(256, 256, { fit: 'contain', background: '#f8f3e8' }).png().toFile(path.join(out, 'avatar.png'));
for (const [name, size] of [['favicon-32x32.png', 32], ['favicon-64x64.png', 64], ['apple-touch-icon.png', 180], ['android-icon-192x192.png', 192], ['android-icon-512x512.png', 512]]) {
  await sharp(path.join(root, sources.icon)).resize(size, size, { fit: 'contain', background: '#f8f3e8' }).flatten({ background: '#f8f3e8' }).png().toFile(path.join(out, name));
}
const png = await readFile(path.join(out, 'favicon-32x32.png'));
const ico = Buffer.alloc(22); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico[6] = 32; ico[7] = 32; ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12); ico.writeUInt32LE(png.length, 14); ico.writeUInt32LE(22, 18);
await writeFile(path.join(out, 'logo.ico'), Buffer.concat([ico, png]));
const placeholder = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect width="640" height="480" rx="24" fill="#f8f3e8"/><rect x="160" y="115" width="320" height="250" rx="24" fill="#e3ebdf"/><circle cx="385" cy="185" r="24" fill="#b5c6ad"/><path d="M185 330l95-105 65 70 42-46 68 81z" fill="#93aa8b"/><path d="M190 390h260" stroke="#d9cdb8" stroke-width="8" stroke-linecap="round"/></svg>';
await writeFile(path.join(out, 'placeholder.svg'), placeholder);
await sharp(Buffer.from(placeholder)).png().toFile(path.join(out, 'placeholder.png'));
const manifest = { method: 'User-provided logo and existing official avatar resized/re-encoded only. User-provided crowned cow icon background extended to opaque square corners with built-in image_gen, then resized/re-encoded; original preserved as source-icon.png. Placeholder is a generic geometric SVG, not a new character.', sources: {} };
for (const [role, file] of Object.entries(sources)) manifest.sources[role] = { file, sha256: createHash('sha256').update(await readFile(path.join(root, file))).digest('hex') };
await writeFile(path.join(out, 'sources.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Community brand assets prepared from existing official files.');
