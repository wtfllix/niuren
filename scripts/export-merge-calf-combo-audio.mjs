import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
const exec = promisify(execFile);

const sourceDirectory = resolve(process.argv[2] || "/tmp");
const version = process.argv[3] || "combo-v1";
if (!/^combo-v\d+$/.test(version)) throw new Error("Use a new combo-vN asset version");
const destination = resolve("public/games/merge-calf/audio", version);
const temporary = await mkdtemp(join(tmpdir(), "merge-calf-combo-audio-"));
const inputs = { good: "good.mp3", amazing: "amazing.wav", excellent: "excellent.wav", unbelievable: "unbelievable.wav" };
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const probe = path => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=sample_rate,channels", "-of", "json", path], { encoding: "utf8" }));
async function publish(name, bytes) {
  const path = join(destination, name);
  let existing;
  try { existing = await readFile(path); } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (existing && !existing.equals(bytes)) throw new Error(`${path} already differs; choose a new combo-vN directory`);
  if (!existing) await writeFile(path, bytes, { flag: "wx" });
}
try {
  const clips = {};
  for (const [name, filename] of Object.entries(inputs)) {
    const source = join(sourceDirectory, filename);
    const metadata = probe(source), duration = Number(metadata.format.duration);
    if (!(duration > 0 && duration <= 10)) throw new Error("Expected a short positive-duration voice clip: " + filename);
    const { stderr } = await exec("ffmpeg", ["-hide_banner", "-i", source, "-af", "silencedetect=noise=-42dB:d=0.04", "-f", "null", "-"]);
    const starts = [...stderr.matchAll(/silence_start: ([\d.]+)/g)].map(match => Number(match[1]));
    const ends = [...stderr.matchAll(/silence_end: ([\d.]+)/g)].map(match => Number(match[1]));
    const start = starts[0] === 0 && ends[0] !== undefined ? Math.max(0, ends[0] - .015) : 0;
    const end = ends.length && Math.abs(ends.at(-1) - duration) < .02 ? Math.min(duration, starts.at(-1) + .025) : duration;
    if (end - start < .08) throw new Error("Voice clip would be empty: " + filename);
    const output = join(temporary, name + ".mp3");
    const filter = `atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS,aformat=channel_layouts=mono,afade=t=in:d=0.002,afade=t=out:st=${Math.max(0, end - start - .008)}:d=0.008,loudnorm=I=-18:TP=-2:LRA=7`;
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", source, "-map_metadata", "-1", "-af", filter, "-ar", "44100", "-ac", "1", "-c:a", "libmp3lame", "-q:a", "2", output]);
    const bytes = await readFile(output);
    clips[name] = { source: filename, sourceSha256: hash(await readFile(source)), sourceDuration: duration,
      trimStart: start, trimEnd: end, file: name + ".mp3", bytes: bytes.length, sha256: hash(bytes), duration: Number(probe(output).format.duration) };
  }
  await mkdir(destination, { recursive: true });
  for (const [name, clip] of Object.entries(clips)) await publish(clip.file, await readFile(join(temporary, name + ".mp3")));
  await publish("sources.json", Buffer.from(JSON.stringify({ version, source: "User-provided combo voice clips", processing: "Trim -42dB silence with 15ms leading/25ms trailing padding; 2ms/8ms fades; mono 44.1kHz MP3 VBR q2; -18 LUFS, -2dBTP target; preserve pitch and speed", clips }, null, 2) + "\n"));
  console.log(JSON.stringify({ destination, clips }, null, 2));
} finally { await rm(temporary, { recursive: true, force: true }); }
