"use client";

import { useMemo, useState } from "react";
import type { Video } from "@/lib/types";

type AvailableVideo = Video & { personName: string };
const PAGE_SIZE = 8;

export function VideoAssociation({
  videos,
  selectedIds,
  onChange,
  emptyText = "视频库中还没有匹配的视频。",
}: {
  videos: AvailableVideo[];
  selectedIds: string[];
  onChange: (videoIds: string[]) => void;
  emptyText?: string;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selected = selectedIds.map((id) => videos.find((video) => video.id === id)).filter(Boolean) as AvailableVideo[];
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = videos.filter((video) => !normalizedQuery
    || video.title.toLowerCase().includes(normalizedQuery)
    || video.bvid.toLowerCase().includes(normalizedQuery)
    || video.personName.toLowerCase().includes(normalizedQuery));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const moveSelected = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= selectedIds.length) return;
    const next = [...selectedIds];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="manage-video-association">
      <div className="manage-video-search">
        <label>
          <span>搜索视频</span>
          <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="标题、BVID、嘉宾" />
        </label>
        <small>已选 {selectedIds.length} 条 · 匹配 {filtered.length} 条</small>
      </div>

      {selected.length ? (
        <section className="manage-video-selected" aria-label="已选视频及顺序">
          <header><strong>已选视频</strong><span>前一条视频会先出现在行程详情中</span></header>
          <ol>
            {selected.map((video, index) => (
              <li key={video.id}>
                <span>{String(index + 1).padStart(2, "0")}</span>
                <a href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer">{video.title} ↗</a>
                <div>
                  <button type="button" aria-label={`向前移动 ${video.title}`} disabled={index === 0} onClick={() => moveSelected(index, -1)}>↑</button>
                  <button type="button" aria-label={`向后移动 ${video.title}`} disabled={index === selected.length - 1} onClick={() => moveSelected(index, 1)}>↓</button>
                  <button type="button" aria-label={`移除 ${video.title}`} onClick={() => onChange(selectedIds.filter((id) => id !== video.id))}>×</button>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <div className="event-video-picker">
        {visible.map((video) => {
          const isSelected = selectedSet.has(video.id);
          return (
            <div key={video.id} className={isSelected ? "is-selected" : ""}>
              <label>
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => onChange(isSelected ? selectedIds.filter((id) => id !== video.id) : [...selectedIds, video.id])}
                />
                <span>
                  <a className="manager-video-title-link" href={video.bilibiliUrl} target="_blank" rel="noopener noreferrer">{video.title} ↗</a>
                  <small>{video.personName} · {video.bvid} · {video.date}</small>
                </span>
              </label>
            </div>
          );
        })}
        {!visible.length ? <p className="manage-video-empty">{emptyText}</p> : null}
      </div>

      <nav className="event-video-pagination" aria-label="视频搜索分页">
        <span>第 {currentPage} / {pageCount} 页</span>
        <div>
          <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>上一页</button>
          <button type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>下一页</button>
        </div>
      </nav>
    </div>
  );
}
