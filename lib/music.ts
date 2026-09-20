import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import rawMusic from "@/content/music.json";

const audioPathSchema = z.string().refine((value) => (
  value.startsWith("/audio/")
  && !value.includes("..")
  && /\.(mp3|m4a|ogg|wav)$/i.test(value)
), "歌曲必须是 public/audio 中的 MP3、M4A、OGG 或 WAV 文件");

const neteaseEmbedUrlSchema = z.string().max(500).default("").refine((value) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "music.163.com" || url.hostname.endsWith(".music.163.com")) && url.pathname === "/outchain/player";
  } catch {
    return false;
  }
}, "网易云播放器地址必须是 music.163.com/outchain/player 的 HTTPS 地址");

const trackSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{3,80}$/i),
  title: z.string().min(1).max(100),
  artist: z.string().max(80).default(""),
  src: audioPathSchema,
});

export const musicSchema = z.object({
  enabled: z.boolean().default(true),
  buttonLabel: z.string().min(1).max(30),
  emptyText: z.string().min(1).max(30),
  neteaseEmbedUrl: neteaseEmbedUrlSchema,
  tracks: z.array(trackSchema).max(100),
}).superRefine((value, ctx) => {
  const ids = new Set<string>();
  value.tracks.forEach((track, index) => {
    if (ids.has(track.id)) {
      ctx.addIssue({ code: "custom", message: `歌曲 ID 重复：${track.id}`, path: ["tracks", index, "id"] });
    }
    ids.add(track.id);
  });
});

function verifyAudioFiles(tracks: z.infer<typeof trackSchema>[]) {
  if (process.env.NODE_ENV === "test" || process.env.ALLOW_MISSING_AUDIO_FILES === "true") return;
  const audioDirectory = path.resolve(process.cwd(), "public", "audio");
  for (const track of tracks) {
    const absolutePath = path.resolve(process.cwd(), "public", track.src.slice(1));
    if (!absolutePath.startsWith(`${audioDirectory}${path.sep}`) || !fs.existsSync(absolutePath)) {
      throw new Error(`歌曲 ${track.title} 缺少文件：${track.src}`);
    }
  }
}

export function parseMusic(value: unknown) {
  const parsed = musicSchema.parse(value);
  verifyAudioFiles(parsed.tracks);
  return parsed;
}

const parsedMusic = parseMusic(rawMusic);

export type MusicTrack = z.infer<typeof trackSchema>;
export type MusicConfig = z.infer<typeof musicSchema>;
export const music = parsedMusic;
