"use client";

import { useState } from "react";

type Snapshot = {
  id: string;
  version: string;
  createdAt: string;
  bytes: number;
};

export function ContentHistoryPanel({
  file,
  version,
  disabled,
  onRestored,
}: {
  file: string;
  version: string;
  disabled?: boolean;
  onRestored: (version: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "restoring" | "error" | "restored">("idle");
  const [message, setMessage] = useState("");

  const load = async () => {
    setState("loading");
    setMessage("");
    try {
      const response = await fetch(`/api/manage/content-history?file=${encodeURIComponent(file)}`, { cache: "no-store" });
      const result = await response.json() as { ok?: boolean; snapshots?: Snapshot[]; error?: string };
      if (!response.ok || !result.ok || !result.snapshots) throw new Error(result.error ?? "读取历史快照失败。");
      setSnapshots(result.snapshots);
      setState("idle");
    } catch (error) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "读取历史快照失败。");
    }
  };

  const restore = async (snapshot: Snapshot) => {
    if (!window.confirm("恢复历史快照会覆盖当前文件，并先保留当前版本。确定继续吗？")) return;
    setState("restoring");
    setMessage("");
    try {
      const response = await fetch("/api/manage/content-history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file, snapshotId: snapshot.id, expectedVersion: version }),
      });
      const result = await response.json() as { ok?: boolean; version?: string; error?: string };
      if (!response.ok || !result.ok || !result.version) throw new Error(result.error ?? "恢复失败。");
      onRestored(result.version);
      setState("restored");
      setMessage("历史快照已恢复。请重新载入页面确认内容。");
    } catch (error) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "恢复失败。");
    }
  };

  return (
    <section className="manage-history">
      <button
        className="manage-history-trigger"
        type="button"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void load();
        }}
      >
        本地历史快照
      </button>
      {open ? (
        <div className="manage-history-panel">
          <header>
            <div><strong>最近 {snapshots.length} 个版本</strong><span>保存在 .local/content-history，不会进入正式内容清单。</span></div>
            <button type="button" onClick={() => void load()} disabled={state === "loading" || state === "restoring"}>刷新</button>
          </header>
          {message ? <p className={`manage-history-message is-${state}`}>{message}</p> : null}
          {state === "loading" ? <p>正在读取…</p> : null}
          {!snapshots.length && state !== "loading" ? <p>还没有历史快照，下一次保存后会自动生成。</p> : null}
          {snapshots.map((snapshot) => (
            <div className="manage-history-row" key={snapshot.id}>
              <div>
                <strong>{new Date(snapshot.createdAt).toLocaleString("zh-CN")}</strong>
                <span>{snapshot.version.slice(0, 12)} · {Math.max(1, Math.round(snapshot.bytes / 1024))} KB</span>
              </div>
              <button type="button" disabled={state === "restoring" || disabled} onClick={() => void restore(snapshot)}>
                {state === "restoring" ? "恢复中…" : "校验并恢复"}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
