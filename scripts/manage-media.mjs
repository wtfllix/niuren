import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inventory, readStorage, writeManifest } from "./media/catalog.mjs";
import { verifyDelivery } from "./media/delivery.mjs";
import { createOssClient, syncMissing } from "./media/oss.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const command = process.argv[2] ?? "inventory";
const allowed = new Set(["inventory", "verify", "sync", "release"]);
if (!allowed.has(command) || process.argv.length > 3) {
  console.error("用法：node scripts/manage-media.mjs inventory|verify|sync|release");
  process.exitCode = 1;
} else {
  try {
    // Read only this dedicated file. Application/database secrets are not needed.
    try { process.loadEnvFile(path.join(root, ".env.media.local")); }
    catch (error) { if (error.code !== "ENOENT") throw new Error("无法读取 .env.media.local。"); }
    const storage = await readStorage(root);
    const files = await inventory(root, storage);
    const manifest = await writeManifest(root, storage, files);
    console.log(`资源清单：${files.filter((x) => x.kind === "audio").length} 段音频，${files.filter((x) => x.kind === "video").length} 段视频，${(files.reduce((n, x) => n + x.bytes, 0) / 1048576).toFixed(2)} MiB。`);
    console.log(`清单已写入 ${path.relative(root, manifest)}（对象路径与本地文件一一对应）。`);
    if (command === "sync" || command === "release") {
      const client = await createOssClient(storage);
      const result = await syncMissing(files, client, (row) => {
        if (row.action === "uploaded") console.log(`已上传：${row.path}`);
      });
      console.log(`OSS 增量同步完成：新增 ${result.uploaded}，已存在且一致 ${result.unchanged}；不删除或覆盖旧资源。`);
    }
    if (command !== "inventory") {
      const results = await verifyDelivery(files, storage.deliveryBases, { retries: command === "verify" ? 1 : 3,
        onResult: (row) => { if (!row.ok) console.error(`加速校验失败：${row.base}${row.path}：${row.error}`); } });
      const failures = results.filter((row) => !row.ok);
      await fs.writeFile(path.join(root, ".local/media/delivery-report.json"), JSON.stringify({ ok: !failures.length, results }, null, 2) + "\n");
      if (failures.length) throw new Error(`${failures.length} 项加速校验未通过；发布已阻止。详情见 .local/media/delivery-report.json。手动上传后重新运行 npm run media:verify。`);
      console.log(`两条加速线路全部通过：${results.length} 项，已核对内容校验值、大小、类型和 206 分段读取。`);
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
