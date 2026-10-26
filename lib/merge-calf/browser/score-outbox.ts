import { validateMergeCalfRun, type MergeCalfRun } from "../core/score";

export const SCORE_OUTBOX_PREFIX = "niuren:merge-calf:score:v1:";
export type PendingScore = {
  version: 1; run: MergeCalfRun; ownerId: string | null; claim: boolean;
  rateLimited?: boolean; createdAt: number; attempts: number; nextAttemptAt: number; rejected?: string;
};
export type ScoreStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** One key per run avoids lost updates when another tab finishes a different run. */
export class ScoreOutbox {
  private items = new Map<string, PendingScore>();
  private persisted = new Set<string>();
  warning = "";
  constructor(private readonly storage: ScoreStorage | null) {
    if (!storage) this.warning = "浏览器无法保存待上传成绩，请保持本页打开直至上传成功。";
    this.reload();
  }
  reload() {
    if (!this.storage) return;
    try {
      const found = new Set<string>();
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        if (!key?.startsWith(SCORE_OUTBOX_PREFIX)) continue;
        try {
          const item = JSON.parse(this.storage.getItem(key) ?? "null") as PendingScore | null;
          if (!item || item.version !== 1 || typeof item.run?.runId !== "string" || key !== SCORE_OUTBOX_PREFIX + item.run.runId
            || !(item.ownerId === null || (typeof item.ownerId === "string" && item.ownerId.length > 0 && item.ownerId.length <= 128)) || typeof item.claim !== "boolean"
            || (item.rejected !== undefined && typeof item.rejected !== "string")
            || !Number.isFinite(item.createdAt) || !Number.isFinite(new Date(item.createdAt).getTime()) || !Number.isInteger(item.attempts) || item.attempts < 0 || !Number.isFinite(item.nextAttemptAt)) continue;
          const check = validateMergeCalfRun(item.run);
          if (!check.ok) item.rejected = check.message;
          found.add(item.run.runId); this.items.set(item.run.runId, item);
        } catch { /* Ignore unrelated/corrupt local records without deleting them. */ }
      }
      for (const id of this.persisted) if (!found.has(id)) this.items.delete(id);
      this.persisted = found;
    } catch { this.warning = "浏览器无法保存待上传成绩，请保持本页打开直至上传成功。"; }
  }
  all() { return [...this.items.values()].sort((a, b) => a.createdAt - b.createdAt); }
  private put(item: PendingScore) {
    this.items.set(item.run.runId, item);
    try {
      if (!this.storage) throw new Error("No storage");
      this.storage.setItem(SCORE_OUTBOX_PREFIX + item.run.runId, JSON.stringify(item));
      this.persisted.add(item.run.runId);
    } catch { this.warning = "浏览器无法保存待上传成绩，请保持本页打开直至上传成功。"; }
  }
  add(run: MergeCalfRun, ownerId: string | null) {
    if (this.items.has(run.runId)) return;
    this.put({ version: 1, run: structuredClone(run), ownerId, claim: false, createdAt: Date.now(), attempts: 0, nextAttemptAt: 0 });
  }
  authorizeGuests() { for (const item of this.all()) if (!item.ownerId) this.put({ ...item, claim: true }); }
  claim(accountId: string) { for (const item of this.all()) if (!item.ownerId && item.claim) this.put({ ...item, ownerId: accountId, claim: false }); }
  defer(item: PendingScore, delay: number, rateLimited = false) { this.put({ ...item, rateLimited, attempts: item.attempts + 1, nextAttemptAt: Date.now() + delay }); }
  reject(item: PendingScore, reason: string) { this.put({ ...item, rejected: reason }); }
  /** User-requested deletion must not disappear from the UI if storage rejects it. */
  discard(id: string): boolean {
    try { this.storage?.removeItem(SCORE_OUTBOX_PREFIX + id); }
    catch { return false; }
    this.items.delete(id); this.persisted.delete(id);
    return true;
  }
  remove(id: string) {
    this.items.delete(id); this.persisted.delete(id);
    try { this.storage?.removeItem(SCORE_OUTBOX_PREFIX + id); }
    catch { this.warning = "上传已成功，但浏览器未能清理本地回执；重复补传不会重复计分。"; }
  }
}
