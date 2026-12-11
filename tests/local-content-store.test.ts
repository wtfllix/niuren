import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ContentVersionConflictError,
  listLocalContentHistory,
  saveLocalContent,
  versionForText,
} from "@/lib/local-content-store";

const temporaryDirectories: string[] = [];

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "niuren-content-store-"));
  temporaryDirectories.push(root);
  await mkdir(path.join(root, "content"), { recursive: true });
  const initial = [{ id: "item-1", title: "初始内容" }];
  await writeFile(path.join(root, "content", "people.json"), `${JSON.stringify(initial, null, 2)}\n`);
  vi.spyOn(process, "cwd").mockReturnValue(root);
  return { root, initial, version: versionForText(await readFile(path.join(root, "content", "people.json"), "utf8")) };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("local content store", () => {
  it("rejects stale writes without changing the current file", async () => {
    const { root, initial, version } = await fixture();
    await saveLocalContent({
      file: "people.json",
      value: [{ id: "item-1", title: "新内容" }],
      expectedVersion: version,
    });

    await expect(saveLocalContent({
      file: "people.json",
      value: [{ id: "item-1", title: "旧标签页覆盖" }],
      expectedVersion: version,
    })).rejects.toBeInstanceOf(ContentVersionConflictError);

    const current = JSON.parse(await readFile(path.join(root, "content", "people.json"), "utf8"));
    expect(current[0].title).toBe("新内容");
    expect(initial[0].title).toBe("初始内容");
  });

  it("uses unique temporary files and keeps bounded history outside content", async () => {
    const { root, version } = await fixture();
    let currentVersion = version;
    for (let index = 0; index < 12; index += 1) {
      const saved = await saveLocalContent({
        file: "people.json",
        value: [{ id: "item-1", title: `版本 ${index}` }],
        expectedVersion: currentVersion,
      });
      currentVersion = saved.version;
    }

    const contentFiles = await readdir(path.join(root, "content"));
    expect(contentFiles).toEqual(["people.json"]);
    const history = await listLocalContentHistory("people.json");
    expect(history).toHaveLength(10);
    expect(history[0].version).toBe(currentVersion);
    expect(await readdir(path.join(root, ".local", "content-history", "people"))).toHaveLength(10);
  });
});
