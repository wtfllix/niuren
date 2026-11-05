// SPDX-License-Identifier: AGPL-3.0-or-later
const sharp = require('sharp');
const { Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const MAX_PIXELS = 40_000_000;
const MAX_ANIMATED_BYTES = 5 * 1024 * 1024;
const options = { failOn: 'warning', limitInputPixels: MAX_PIXELS };
const messages = {
  invalid: '无法解码这张图片，请选择完整的 JPG、PNG、GIF 或 WebP 图片。',
  pixels: '图片像素过大，最多支持 4000 万像素。',
  animation: '动图最多 5 MiB、100 帧、单帧 2048×2048，总像素不超过 4000 万。',
  avatar: '头像暂不支持动图，请选择静态图片。',
  animatedFormat: '动态图片请使用 GIF 格式。',
  busy: '图片处理繁忙，请稍后重试。',
  purpose: '图片用途无效。'
};
// Bound active decodes rather than queuing an unbounded number of large upload buffers.
let active = 0;
async function processImage(buffer, purpose = 'post') {
  if (!['avatar','post'].includes(purpose)) throw new Error(messages.purpose);
  if (active >= 2) throw new Error(messages.busy);
  active++;
  try {
    let metadata;
    try { metadata = await sharp(buffer, options).metadata(); }
    catch (error) { throw new Error(/pixel limit/i.test(error.message) ? messages.pixels : messages.invalid); }
    const frames = metadata.pages || 1;
    const width = metadata.width, height = metadata.pageHeight || metadata.height;
    if (!width || !height || width * height * frames > MAX_PIXELS) throw new Error(messages.pixels);
    if (!['jpeg','png','gif','webp'].includes(metadata.format)) throw new Error(messages.invalid);
    if (frames > 1 && purpose === 'avatar') throw new Error(messages.avatar);
    if (frames > 1 && metadata.format !== 'gif') throw new Error(messages.animatedFormat);
    if (metadata.format === 'gif') {
      if (buffer.length > MAX_ANIMATED_BYTES || frames > 100 || width > 2048 || height > 2048) throw new Error(messages.animation);
      // Decode every frame without retaining a second full-size raw buffer. Never flatten an animation.
      await pipeline(sharp(buffer, { ...options, animated: true }).raw(), new Writable({ write(_chunk, _encoding, done) { done(); } }));
      if (purpose !== 'avatar') return { data: buffer, mime: 'image/' + metadata.format, extension: '.' + metadata.format, thumbnail: null };
    }
    const image = sharp(buffer, options).rotate();
    const data = await (purpose === 'avatar'
      ? image.resize(512,512,{fit:'cover',position:'centre'})
      : image.resize(1920,1920,{fit:'inside',withoutEnlargement:true}))
      .webp({quality:85,effort:4}).toBuffer();
    const thumbnail = purpose === 'post'
      ? await sharp(data).resize({width:480,withoutEnlargement:true}).webp({quality:80,effort:4}).toBuffer()
      : null;
    // Sharp strips EXIF/GPS and other input metadata by default.
    return { data, mime:'image/webp', extension:'.webp', thumbnail };
  } catch (error) {
    if (Object.values(messages).includes(error.message)) throw error;
    throw new Error(messages.invalid);
  } finally { active--; }
}
module.exports = { processImage, imageMessages: Object.values(messages), MAX_PIXELS };
