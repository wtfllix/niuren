"use client";

import Image from "next/image";
import { useId, useState } from "react";
import { ContentHistoryPanel } from "@/components/manage/content-history-panel";
import { useLocalEditor } from "@/components/manage/use-local-editor";
import type { RankingBoardDefinition, RankingCatalog, RankingItem } from "@/lib/ranking-items";

type SaveState = "idle" | "saving" | "saved" | "error";

function token() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function createBoard(): RankingBoardDefinition {
  return { id: `board-${token()}`, title: "新榜单", description: "", items: [] };
}

function createItem(): RankingItem {
  return { id: `item-${token()}`, name: "新候选项" };
}

function RankingItemEditor({
  board,
  item,
  index,
  onChange,
  onMove,
  onRemove,
  permanent,
  onBusyChange,
}: {
  board: RankingBoardDefinition;
  item: RankingItem;
  index: number;
  onChange: (update: Partial<RankingItem>) => void;
  onMove: (offset: number) => void;
  onRemove: () => void;
  permanent?: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  const upload = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    onBusyChange(true);
    setUploadError("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("slug", `${board.id}-${item.id}`.replaceAll("_", "-"));
      formData.set("name", "cover");
      formData.set("collection", "ranking");
      const response = await fetch("/api/manage/images", { method: "POST", body: formData });
      const result = await response.json() as { ok?: boolean; path?: string; error?: string };
      if (!response.ok || !result.ok || !result.path) throw new Error(result.error ?? "上传失败。");
      onChange({ image: result.path });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "上传失败。");
    } finally {
      setUploading(false);
      onBusyChange(false);
    }
  };

  return (
    <article className="ranking-manager-item">
      <header>
        <strong>{String(index + 1).padStart(2, "0")} · {item.name || "未命名候选项"}</strong>
        <div>
          <button type="button" onClick={() => onMove(-1)} aria-label="向前移动">↑</button>
          <button type="button" onClick={() => onMove(1)} aria-label="向后移动">↓</button>
          <button className="is-remove" type="button" onClick={onRemove}>删除</button>
        </div>
      </header>
      <div className="manager-form-grid ranking-manager-item-body">
        <label><span>显示名称</span><input value={item.name} maxLength={40} onChange={(event) => onChange({ name: event.target.value })} /></label>
        <label><span>候选项 ID</span><input value={item.id} maxLength={80} readOnly={permanent} onChange={(event) => onChange({ id: event.target.value.toLowerCase() })} /><small>{permanent ? "已保存的永久 ID 不允许修改。" : "同一榜单内唯一。"}</small></label>
        <div className="manager-image-field manager-field-wide">
          <div className="manager-image-preview">
            {item.image ? <Image src={item.image} alt="" fill sizes="150px" unoptimized /> : <span>暂无图片</span>}
          </div>
          <div className="manager-image-controls">
            <strong>候选项图片</strong>
            <div>
              <label className="manager-upload-button" htmlFor={inputId}>{uploading ? "上传中…" : "选择图片"}</label>
              <input id={inputId} type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
              {item.image ? <button type="button" onClick={() => onChange({ image: undefined })}>移除引用</button> : null}
            </div>
            <input value={item.image ?? ""} placeholder="/images/ranking/..." onChange={(event) => onChange({ image: event.target.value || undefined })} />
            {uploadError ? <em>{uploadError}</em> : <small>支持 JPG、PNG、WebP、AVIF，最大 5MB。</small>}
          </div>
        </div>
      </div>
    </article>
  );
}

export function RankingManager({ initialCatalog, initialVersion }: { initialCatalog: RankingCatalog; initialVersion: string }) {
  const editor = useLocalEditor(initialVersion);
  const [catalog, setCatalog] = useState<RankingCatalog>(() => structuredClone(initialCatalog));
  const [selectedBoardId, setSelectedBoardId] = useState(initialCatalog.boards[0]?.id ?? "");
  const [busyAssets, setBusyAssets] = useState<Set<string>>(() => new Set());
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");
  const selectedIndex = catalog.boards.findIndex((board) => board.id === selectedBoardId);
  const selected = selectedIndex >= 0 ? catalog.boards[selectedIndex] : catalog.boards[0];
  const permanentBoards = new Set(initialCatalog.boards.map((board) => board.id));
  const permanentItems = new Set(initialCatalog.boards.flatMap((board) => board.items.map((item) => `${board.id}:${item.id}`)));
  const hasBusyAsset = busyAssets.size > 0;

  const changed = () => {
    editor.markChanged();
    setSaveState("idle");
    setMessage("");
  };

  const updateBoard = (update: Partial<RankingBoardDefinition>) => {
    if (!selected) return;
    setCatalog((current) => ({
      boards: current.boards.map((board) => board.id === selected.id ? { ...board, ...update } : board),
    }));
    if (update.id) setSelectedBoardId(update.id);
    changed();
  };

  const addBoard = () => {
    const board = createBoard();
    setCatalog((current) => ({ boards: [...current.boards, board] }));
    setSelectedBoardId(board.id);
    changed();
  };

  const removeBoard = () => {
    if (!selected || catalog.boards.length === 1) {
      setSaveState("error");
      setMessage("至少需要保留一个榜单。");
      return;
    }
    if (!window.confirm(`确定删除榜单“${selected.title}”及其中 ${selected.items.length} 个候选项吗？`)) return;
    const remaining = catalog.boards.filter((board) => board.id !== selected.id);
    setCatalog({ boards: remaining });
    setSelectedBoardId(remaining[Math.min(selectedIndex, remaining.length - 1)]?.id ?? "");
    changed();
  };

  const addItem = () => {
    if (!selected) return;
    updateBoard({ items: [...selected.items, createItem()] });
  };

  const updateItem = (itemId: string, update: Partial<RankingItem>) => {
    if (!selected) return;
    updateBoard({ items: selected.items.map((item) => item.id === itemId ? { ...item, ...update } : item) });
  };

  const moveItem = (index: number, offset: number) => {
    if (!selected) return;
    const target = index + offset;
    if (target < 0 || target >= selected.items.length) return;
    const items = [...selected.items];
    [items[index], items[target]] = [items[target], items[index]];
    updateBoard({ items });
  };

  const save = async () => {
    if (hasBusyAsset) return;
    const savedRevision = editor.beginSave();
    setSaveState("saving");
    setMessage("正在校验并保存全部榜单……");
    try {
      const normalized: RankingCatalog = {
        boards: catalog.boards.map((board) => ({
          ...board,
          id: board.id.trim(),
          title: board.title.trim(),
          description: board.description.trim(),
          items: board.items.map((item) => ({ ...item, id: item.id.trim(), name: item.name.trim() })),
        })),
      };
      const response = await fetch("/api/manage/ranking", {
        method: "POST",
        headers: { "Content-Type": "application/json", "If-Match": `"${editor.version}"` },
        body: JSON.stringify(normalized),
      });
      const result = await response.json() as { ok?: boolean; catalog?: RankingCatalog; error?: string; version?: string };
      if (!response.ok || !result.ok || !result.catalog || !result.version) throw new Error(result.error ?? "保存失败。");
      const stillClean = editor.completeSave(savedRevision, result.version);
      if (stillClean) {
        setCatalog(result.catalog);
        setSelectedBoardId(result.catalog.boards.find((board) => board.id === selectedBoardId)?.id ?? result.catalog.boards[0].id);
      }
      setSaveState(stillClean ? "saved" : "error");
      setMessage(stillClean ? "已保存到 content/ranking-items.json。线上仍需部署后更新。" : "文件已保存，但保存期间继续编辑的内容仍未保存。请再次保存。");
    } catch (error) {
      setSaveState("error");
      setMessage(error instanceof Error ? error.message : "保存失败。");
    }
  };

  return (
    <div className="people-manager">
      <aside className="manager-sidebar">
        <div className="manager-sidebar-heading"><strong>榜单</strong><span>{catalog.boards.length} 个</span></div>
        <button className="manager-add-person" type="button" onClick={addBoard}>＋ 新增榜单</button>
        <nav aria-label="选择要编辑的榜单">
          {catalog.boards.map((board) => (
            <button key={board.id} type="button" className={board.id === selected?.id ? "is-active" : ""} onClick={() => setSelectedBoardId(board.id)}>
              <strong>{board.title}</strong><span>{board.items.length} 项</span>
            </button>
          ))}
        </nav>
      </aside>
      <section className="manager-editor">
        {selected ? (
          <>
            <div className="manager-toolbar">
              <div><strong>{selected.title}</strong><span>{editor.dirty ? "有尚未保存的修改" : "内容已同步"}</span></div>
              <div className="manager-toolbar-actions">
                <button className="manager-delete" type="button" onClick={removeBoard}>删除榜单</button>
                <button className="manager-save" type="button" onClick={() => void save()} disabled={saveState === "saving" || hasBusyAsset}>{saveState === "saving" ? "保存中…" : "保存全部修改"}</button>
              </div>
            </div>
            {message ? <p className={`manager-message is-${saveState}`} role="status">{message}</p> : null}
            <ContentHistoryPanel file="ranking-items.json" version={editor.version} disabled={saveState === "saving"} onRestored={(version) => { editor.completeSave(editor.beginSave(), version); window.location.reload(); }} />
            <section className="manager-form-section">
              <header><span>01</span><div><h2>榜单信息</h2><p>标题和说明会显示在前台，榜单 ID 用于保存该榜单自己的排序。</p></div></header>
              <div className="manager-form-grid">
                <label><span>榜单标题</span><input value={selected.title} maxLength={50} onChange={(event) => updateBoard({ title: event.target.value })} /></label>
                <label><span>榜单 ID</span><input value={selected.id} maxLength={80} readOnly={permanentBoards.has(selected.id)} onChange={(event) => updateBoard({ id: event.target.value.toLowerCase() })} /><small>{permanentBoards.has(selected.id) ? "已保存的永久 ID 不允许修改。" : "全局唯一。"}</small></label>
                <label className="manager-field-wide"><span>榜单说明（可选）</span><textarea rows={3} maxLength={160} value={selected.description} onChange={(event) => updateBoard({ description: event.target.value })} /></label>
              </div>
            </section>
            <section className="manager-form-section">
              <header><span>02</span><div><h2>候选数据</h2><p>每个榜单只会使用这里维护的候选项。</p></div><button type="button" onClick={addItem}>＋ 新增候选项</button></header>
              <div className="ranking-manager-items">
                {selected.items.map((item, index) => (
                  <RankingItemEditor
                    key={item.id}
                    board={selected}
                    item={item}
                    index={index}
                    onChange={(update) => updateItem(item.id, update)}
                    onMove={(offset) => moveItem(index, offset)}
                    permanent={permanentItems.has(`${selected.id}:${item.id}`)}
                    onBusyChange={(busy) => setBusyAssets((current) => {
                      const next = new Set(current);
                      const key = `${item.id}:image`;
                      if (busy) next.add(key);
                      else next.delete(key);
                      return next;
                    })}
                    onRemove={() => {
                      if (!window.confirm(`删除候选项“${item.name}”吗？`)) return;
                      updateBoard({ items: selected.items.filter((_, itemIndex) => itemIndex !== index) });
                    }}
                  />
                ))}
                {!selected.items.length ? <p className="manager-no-videos">这个榜单还没有候选项。</p> : null}
              </div>
            </section>
          </>
        ) : null}
      </section>
    </div>
  );
}
