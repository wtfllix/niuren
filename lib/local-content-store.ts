import "server-only";

import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const LOCAL_CONTENT_FILES = [
  "people.json",
  "videos.json",
  "timeline-events.json",
  "home-moments.json",
  "music.json",
  "ranking-items.json",
] as const;

export type LocalContentFile = (typeof LOCAL_CONTENT_FILES)[number];

export class ContentVersionConflictError extends Error {
  readonly status = 409;

  constructor(readonly file: LocalContentFile, readonly currentVersion: string) {
    super("本地内容已在另一个标签页或编辑器中更新。请先加载最新版本，再合并当前修改。");
  }
}

const HISTORY_LIMIT = 10;
const fileLocks = new Map<string, Promise<void>>();
let lastSnapshotStamp = 0;

function contentPath(file: LocalContentFile) {
  if (!LOCAL_CONTENT_FILES.includes(file)) throw new Error("不允许访问这个内容文件。");
  return path.resolve(process.cwd(), "content", file);
}

function historyRoot() {
  return path.resolve(process.cwd(), ".local", "content-history");
}

function historyDirectory(file: LocalContentFile) {
  return path.resolve(historyRoot(), file.replace(/\.json$/, ""));
}

export function versionForText(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

function normalizeExpectedVersion(value: string | null | undefined) {
  return value?.trim().replace(/^"|"$/g, "") || "";
}

export function expectedContentVersion(request: Request) {
  return normalizeExpectedVersion(request.headers.get("if-match"));
}

async function readCurrent(file: LocalContentFile) {
  const text = await fs.readFile(contentPath(file), "utf8");
  return { text, version: versionForText(text) };
}

async function withFileLock<T>(key: string, task: () => Promise<T>) {
  const previous = fileLocks.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(task);
  const tail = current.then(() => undefined, () => undefined);
  fileLocks.set(key, tail);
  try {
    return await current;
  } finally {
    if (fileLocks.get(key) === tail) fileLocks.delete(key);
  }
}

async function writeAndSync(file: string, text: string) {
  const handle = await fs.open(file, "wx", 0o600);
  try {
    await handle.writeFile(text, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function pruneHistory(file: LocalContentFile) {
  const directory = historyDirectory(file);
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  const snapshots = await Promise.all(entries
    .filter((entry) => entry.isFile() && /^\d{13}-[a-f0-9]{12}\.json$/.test(entry.name))
    .map(async (entry) => ({ name: entry.name })));
  snapshots.sort((a, b) => b.name.localeCompare(a.name));
  await Promise.all(snapshots.slice(HISTORY_LIMIT).map((entry) => fs.rm(path.join(directory, entry.name), { force: true })));
}

async function saveSnapshot(file: LocalContentFile, text: string, version: string) {
  const directory = historyDirectory(file);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  lastSnapshotStamp = Math.max(Date.now(), lastSnapshotStamp + 1);
  const filename = `${lastSnapshotStamp}-${version.slice(0, 12)}.json`;
  const target = path.resolve(directory, filename);
  if (path.dirname(target) !== directory) throw new Error("历史快照路径校验失败。操作已停止。");
  try {
    await writeAndSync(target, text);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  await pruneHistory(file);
}

export async function readLocalContentVersion(file: LocalContentFile) {
  return (await readCurrent(file)).version;
}

export async function readLocalContent<T>(file: LocalContentFile) {
  const current = await readCurrent(file);
  return { value: JSON.parse(current.text) as T, version: current.version };
}

export async function saveLocalContent<T>({
  file,
  value,
  expectedVersion,
}: {
  file: LocalContentFile;
  value: T;
  expectedVersion?: string | null;
}) {
  const target = contentPath(file);
  const text = `${JSON.stringify(value, null, 2)}\n`;
  const nextVersion = versionForText(text);

  return withFileLock(target, async () => {
    const current = await readCurrent(file);
    const expected = normalizeExpectedVersion(expectedVersion);
    if (expected && expected !== current.version) {
      throw new ContentVersionConflictError(file, current.version);
    }

    await saveSnapshot(file, current.text, current.version);
    const temporary = path.resolve(path.dirname(target), `.${file}.${randomUUID()}.tmp`);
    if (path.dirname(temporary) !== path.dirname(target)) throw new Error("内容临时文件路径校验失败。操作已停止。");
    try {
      await writeAndSync(temporary, text);
      await fs.rename(temporary, target);
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => undefined);
    }

    await saveSnapshot(file, text, nextVersion);
    return { version: nextVersion, value };
  });
}

export async function listLocalContentHistory(file: LocalContentFile) {
  const directory = historyDirectory(file);
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  const snapshots = await Promise.all(entries
    .filter((entry) => entry.isFile() && /^\d{13}-[a-f0-9]{12}\.json$/.test(entry.name))
    .map(async (entry) => {
      const filename = path.join(directory, entry.name);
      const [text, stat] = await Promise.all([fs.readFile(filename, "utf8"), fs.stat(filename)]);
      return {
        id: entry.name,
        version: versionForText(text),
        createdAt: stat.mtime.toISOString(),
        bytes: stat.size,
      };
    }));
  return snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)).slice(0, HISTORY_LIMIT);
}

export async function readLocalContentHistory(file: LocalContentFile, id: string) {
  if (!/^\d{13}-[a-f0-9]{12}\.json$/.test(id)) throw new Error("历史快照编号无效。");
  const directory = historyDirectory(file);
  const target = path.resolve(directory, id);
  if (path.dirname(target) !== directory) throw new Error("历史快照路径校验失败。操作已停止。");
  return JSON.parse(await fs.readFile(target, "utf8")) as unknown;
}
