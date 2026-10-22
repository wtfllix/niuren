"use client";

import { FormEvent, useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { InteractionReward } from "@/lib/interaction-rewards";
import { notifyPointReward } from "@/lib/point-feedback";
import {
  NIUREN_NOTE_MAX_LENGTH,
  NIUREN_NOTES_PER_PAGE,
  NIUREN_NOTE_NICKNAME_MAX_LENGTH,
  type NiurenNote,
  type NiurenNoteSort,
  type NiurenNotesResponse,
} from "@/lib/niuren-note-types";

type SubmissionResponse = { pending?: boolean; message?: string; error?: string; reward?: InteractionReward };

function formatNoteDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function orderNotes(notes: NiurenNote[], sort: NiurenNoteSort) {
  return [...notes].sort((left, right) => {
    if (Boolean(left.pinnedAt) !== Boolean(right.pinnedAt)) {
      return left.pinnedAt ? -1 : 1;
    }
    if (left.pinnedAt && right.pinnedAt && left.pinnedAt !== right.pinnedAt) {
      return new Date(right.pinnedAt).valueOf() - new Date(left.pinnedAt).valueOf();
    }
    if (sort === "liked" && left.likeCount !== right.likeCount) {
      return right.likeCount - left.likeCount;
    }
    const timeDifference = new Date(right.createdAt).valueOf() - new Date(left.createdAt).valueOf();
    const idDifference = right.id.localeCompare(left.id, undefined, { numeric: true });
    return (sort === "oldest" ? -1 : 1) * (timeDifference || idDifference);
  });
}

function filterNotesByNickname(notes: NiurenNote[], nickname: string) {
  const query = nickname.trim().toLocaleLowerCase();
  if (!query) return notes;
  return notes.filter((note) => note.nickname.toLocaleLowerCase().includes(query));
}

function estimateBoardSpan(note: NiurenNote, index: number) {
  const visualLines = note.content
    .split("\n")
    .reduce((lines, part) => lines + Math.max(1, Math.ceil(part.length / 18)), 0);
  return Math.min(76, Math.max(28, 23 + visualLines * 3 + (index % 4)));
}

export function NiurenNoteWall({ fallbackNotes = [] }: { fallbackNotes?: NiurenNote[] }) {
  const [notes, setNotes] = useState<NiurenNote[]>([]);
  const [count, setCount] = useState(0);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState("");
  const [nickname, setNickname] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [sort, setSort] = useState<NiurenNoteSort>("recent");
  const [nicknameSearch, setNicknameSearch] = useState("");
  const [nicknameFilter, setNicknameFilter] = useState("");
  const [likingIds, setLikingIds] = useState<Set<string>>(() => new Set());
  const [poppingLikeIds, setPoppingLikeIds] = useState<Set<string>>(() => new Set());
  const [usingFallback, setUsingFallback] = useState(false);
  const [isDesktopLayout, setIsDesktopLayout] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerInviting, setComposerInviting] = useState(false);
  const [boardPage, setBoardPage] = useState(0);
  const [pageInput, setPageInput] = useState("1");
  const noteList = useRef<HTMLOListElement>(null);
  const likingIdsRef = useRef(new Set<string>());
  const sortRef = useRef<NiurenNoteSort>("recent");
  const nicknameSearchId = useId();
  const filteredNotes = filterNotesByNickname(notes, nicknameFilter);
  const displayedNotes = usingFallback
    ? filteredNotes.slice(boardPage * NIUREN_NOTES_PER_PAGE, (boardPage + 1) * NIUREN_NOTES_PER_PAGE)
    : filteredNotes;
  const boardPageCount = Math.max(1, Math.ceil(count / NIUREN_NOTES_PER_PAGE));

  const loadPage = useCallback(async (signal?: AbortSignal) => {
    const parameters = new URLSearchParams({ sort, page: String(boardPage + 1) });
    if (nicknameFilter) parameters.set("nickname", nicknameFilter);
    const response = await fetch(`/api/v1/notes?${parameters}`, { cache: "no-store", signal });
    const result = await response.json() as NiurenNotesResponse;
    if (!response.ok || !result.enabled) throw new Error(result.error ?? "便利贴暂时无法读取。");
    return result;
  }, [boardPage, nicknameFilter, sort]);

  useEffect(() => {
    const controller = new AbortController();
    void loadPage(controller.signal).then((result) => {
      setNotes(result.notes);
      setCount(result.count);
      const lastPage = Math.max(0, Math.ceil(result.count / NIUREN_NOTES_PER_PAGE) - 1);
      if (boardPage > lastPage) {
        setBoardPage(lastPage);
        setPageInput(String(lastPage + 1));
      }
      setEnabled(true);
      setUsingFallback(false);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setEnabled(false);
      if (fallbackNotes.length) {
        const fallback = orderNotes(filterNotesByNickname(fallbackNotes, nicknameFilter), sort);
        setNotes(fallback);
        setCount(fallback.length);
        const lastPage = Math.max(0, Math.ceil(fallback.length / NIUREN_NOTES_PER_PAGE) - 1);
        if (boardPage > lastPage) {
          setBoardPage(lastPage);
          setPageInput(String(lastPage + 1));
        }
        setUsingFallback(true);
        setMessage("");
      } else {
        setNotes([]);
        setCount(0);
        setUsingFallback(false);
        setMessage(error instanceof Error ? error.message : "便利贴暂时无法读取。");
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [boardPage, fallbackNotes, loadPage, nicknameFilter, sort]);

  const changePage = (page: number) => {
    if (loading || !Number.isInteger(page)) return;
    const nextPage = Math.max(0, Math.min(boardPageCount - 1, page));
    if (nextPage !== boardPage) setLoading(true);
    setBoardPage(nextPage);
    setPageInput(String(nextPage + 1));
  };

  useEffect(() => {
    const query = window.matchMedia("(min-width: 761px)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let invitationTimer: ReturnType<typeof setTimeout> | undefined;
    const syncDesktopLayout = () => {
      setIsDesktopLayout(query.matches);
      if (invitationTimer) clearTimeout(invitationTimer);
      if (query.matches && !reducedMotion.matches) {
        setComposerInviting(true);
        invitationTimer = setTimeout(() => setComposerInviting(false), 3_600);
      } else {
        setComposerInviting(false);
      }
    };
    syncDesktopLayout();
    query.addEventListener("change", syncDesktopLayout);
    return () => {
      if (invitationTimer) clearTimeout(invitationTimer);
      query.removeEventListener("change", syncDesktopLayout);
    };
  }, []);

  useEffect(() => {
    const list = noteList.current;
    if (!list) return;
    if (isDesktopLayout) {
      list.classList.remove("has-note-reveal");
      list.querySelectorAll<HTMLLIElement>("li.is-on-board-page").forEach((item) => item.classList.add("is-stuck"));
      return;
    }
    const items = Array.from(list.querySelectorAll<HTMLLIElement>("li:not(.is-stuck)"));
    list.classList.add("has-note-reveal");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      items.forEach((item) => item.classList.add("is-stuck"));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-stuck");
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.16, rootMargin: "0px 0px -7% 0px" });
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [boardPage, displayedNotes, isDesktopLayout]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || nickname.trim().length < 1 || content.trim().length < 2) return;
    if (usingFallback) {
      const localNote: NiurenNote = {
        id: `local-${Date.now()}`,
        nickname: nickname.trim(),
        content: content.trim(),
        createdAt: new Date().toISOString(),
        pinnedAt: null,
        likeCount: 0,
        likedByViewer: false,
      };
      const matchesNickname = filterNotesByNickname([localNote], nicknameFilter).length > 0;
      setNotes((current) => orderNotes([localNote, ...current], sort));
      setCount((current) => current + (matchesNickname ? 1 : 0));
      setContent("");
      setNickname("");
      setMessage("已经贴上去了。");
      return;
    }
    setSubmitting(true);
    setMessage("");
    try {
      const response = await fetch("/api/v1/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nickname, content }),
      });
      const result = await response.json() as SubmissionResponse;
      if (!response.ok || !result.pending) throw new Error(result.error ?? "便利贴提交失败。");
      notifyPointReward(result.reward, "便利贴提交成功，");
      setContent("");
      setNickname("");
      setMessage(result.message ?? "便利贴已提交，审核通过后会显示在墙上。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "便利贴提交失败，请稍后再试。");
    } finally {
      setSubmitting(false);
    }
  };

  const toggleLike = async (note: NiurenNote) => {
    if (likingIdsRef.current.has(note.id)) return;
    const nextLiked = !note.likedByViewer;
    setPoppingLikeIds((current) => new Set(current).add(note.id));

    if (usingFallback || enabled !== true) {
      setNotes((current) => orderNotes(current.map((item) => (
        item.id === note.id
          ? {
              ...item,
              likedByViewer: nextLiked,
              likeCount: Math.max(0, item.likeCount + (nextLiked ? 1 : -1)),
            }
          : item
      )), sortRef.current));
      return;
    }

    likingIdsRef.current.add(note.id);
    setLikingIds(new Set(likingIdsRef.current));
    setMessage("");
    setNotes((current) => orderNotes(current.map((item) => (
      item.id === note.id
        ? {
            ...item,
            likedByViewer: nextLiked,
            likeCount: Math.max(0, item.likeCount + (nextLiked ? 1 : -1)),
          }
        : item
    )), sortRef.current));

    try {
      const response = await fetch(`/api/v1/notes/${encodeURIComponent(note.id)}/like`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liked: nextLiked }),
      });
      const result = await response.json() as {
        enabled?: boolean;
        likeCount?: number;
        liked?: boolean;
        error?: string;
      };
      if (!response.ok || !result.enabled) {
        throw new Error(result.error ?? "点赞失败，请稍后再试。");
      }
      setNotes((current) => orderNotes(current.map((item) => (
        item.id === note.id
          ? {
              ...item,
              likeCount: result.likeCount ?? item.likeCount,
              likedByViewer: result.liked ?? nextLiked,
            }
          : item
      )), sortRef.current));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "点赞失败，请稍后再试。");
      setNotes((current) => orderNotes(current.map((item) => (
        item.id === note.id
          ? { ...item, likeCount: note.likeCount, likedByViewer: note.likedByViewer }
          : item
      )), sortRef.current));
    } finally {
      likingIdsRef.current.delete(note.id);
      setLikingIds(new Set(likingIdsRef.current));
    }
  };

  const changeSort = (nextSort: NiurenNoteSort) => {
    if (nextSort === sortRef.current) return;
    sortRef.current = nextSort;
    setSort(nextSort);
    setNotes([]);
    setLoading(true);
    setMessage("");
    setBoardPage(0);
    setPageInput("1");
  };

  const applyNicknameFilter = (value: string) => {
    const nextNicknameFilter = value.trim();
    setNicknameSearch(nextNicknameFilter);
    if (nextNicknameFilter === nicknameFilter) return;
    setNicknameFilter(nextNicknameFilter);
    setNotes([]);
    setLoading(true);
    setMessage("");
    setBoardPage(0);
    setPageInput("1");
  };

  return (
    <div className="niuren-notes-layout" aria-busy={loading || submitting}>
      <section
        className={`niuren-note-composer${composerOpen ? " is-open" : ""}${composerInviting && !composerOpen ? " is-inviting" : ""}`}
        aria-label="写一张给牛人的便利贴"
      >
        <button
          type="button"
          className="niuren-note-composer-toggle"
          aria-controls="niuren-note-composer-form"
          aria-expanded={composerOpen}
          aria-label={composerOpen ? "收起新建便利贴" : "打开新建便利贴"}
          onClick={() => {
            setComposerInviting(false);
            setComposerOpen((current) => !current);
          }}
        >
          <span className="sr-only">{composerOpen ? "收起" : "新建便利贴"}</span>
        </button>
        <p>TO：牛人</p>
        <form
          id="niuren-note-composer-form"
          aria-hidden={isDesktopLayout && !composerOpen ? true : undefined}
          inert={isDesktopLayout && !composerOpen ? true : undefined}
          onSubmit={(event) => void submit(event)}
        >
          <label className="niuren-note-nickname" htmlFor="niuren-note-nickname">
            <span>你的昵称</span>
            <input
              id="niuren-note-nickname"
              type="text"
              maxLength={NIUREN_NOTE_NICKNAME_MAX_LENGTH}
              value={nickname}
              placeholder="昵称可以搜索，取个特别的名字吧～"
              onChange={(event) => setNickname(event.target.value)}
              disabled={submitting || (enabled === false && !usingFallback)}
            />
          </label>
          <label className="sr-only" htmlFor="niuren-note-content">写给牛人的话</label>
          <textarea
            id="niuren-note-content"
            rows={5}
            maxLength={NIUREN_NOTE_MAX_LENGTH}
            value={content}
            placeholder="认真写下想说的话吧，你的便利贴有机会被精选哦～"
            onChange={(event) => setContent(event.target.value)}
            disabled={submitting || (enabled === false && !usingFallback)}
          />
          <div>
            <span>{content.length}/{NIUREN_NOTE_MAX_LENGTH}</span>
            <button
              type="submit"
              disabled={submitting
                || (enabled !== true && !usingFallback)
                || nickname.trim().length < 1
                || content.trim().length < 2}
            >
              {submitting ? "正在贴…" : "贴到墙上"}
            </button>
          </div>
        </form>
        {message ? <p className="niuren-note-message" role="status">{message}</p> : null}
      </section>

      <section className="niuren-note-stream" aria-labelledby="niuren-note-stream-title">
        <header>
          <div>
            <p>NOTE WALL</p>
            <h2 id="niuren-note-stream-title">大家留下的话</h2>
          </div>
          {enabled || usingFallback ? (
            <div className="niuren-note-stream-tools">
              <svg
                className="niuren-note-stream-illustration"
                viewBox="0 0 1448 1086"
                aria-hidden="true"
              >
                <image href="/images/say-note-cow.png?v=20260828-111259" width="1448" height="1086" />
              </svg>
              <span>{count} 张便利贴</span>
              <div className="niuren-note-stream-controls">
                <form
                  className="niuren-note-search"
                  role="search"
                  onSubmit={(event) => {
                    event.preventDefault();
                    applyNicknameFilter(nicknameSearch);
                  }}
                >
                  <label className="sr-only" htmlFor={nicknameSearchId}>按昵称搜索留言</label>
                  <input
                    id={nicknameSearchId}
                    type="search"
                    maxLength={NIUREN_NOTE_NICKNAME_MAX_LENGTH}
                    value={nicknameSearch}
                    placeholder="按昵称搜索"
                    onChange={(event) => setNicknameSearch(event.target.value)}
                  />
                  {nicknameSearch ? (
                    <button type="button" className="niuren-note-search-clear" aria-label="清除昵称搜索" onClick={() => applyNicknameFilter("")}>×</button>
                  ) : null}
                  <button type="submit" className="niuren-note-search-submit" aria-label="搜索昵称">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="10.5" cy="10.5" r="5.5" />
                      <path d="m15 15 4 4" />
                    </svg>
                  </button>
                </form>
                <div className="niuren-note-sort" role="group" aria-label="便利贴排序方式">
                  <button
                    type="button"
                    aria-pressed={sort === "recent"}
                    onClick={() => changeSort("recent")}
                  >
                    最晚到最早
                  </button>
                  <button
                    type="button"
                    aria-pressed={sort === "oldest"}
                    onClick={() => changeSort("oldest")}
                  >
                    最早到最晚
                  </button>
                  <button
                    type="button"
                    aria-pressed={sort === "liked"}
                    onClick={() => changeSort("liked")}
                  >
                    按点赞
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </header>

        {count > 0 && (enabled || usingFallback) ? (
          <form
            className="niuren-note-board-pagination"
            aria-label="便利贴翻页"
            onSubmit={(event) => {
              event.preventDefault();
              if (pageInput.trim()) changePage(Number(pageInput) - 1);
            }}
          >
            <button type="button" disabled={loading || boardPage === 0} aria-label="上一页便利贴" onClick={() => changePage(boardPage - 1)}>← 上一页</button>
            <span aria-live="polite">第 {boardPage + 1} / {boardPageCount} 页</span>
            <button type="button" disabled={loading || boardPage >= boardPageCount - 1} aria-label="下一页便利贴" onClick={() => changePage(boardPage + 1)}>下一页 →</button>
            <label>
              跳至
              <input type="number" aria-label="跳转页码" min={1} max={boardPageCount} step={1} value={pageInput} disabled={loading} onChange={(event) => setPageInput(event.target.value)} />
              页
            </label>
            <button type="submit" disabled={loading}>跳转</button>
          </form>
        ) : null}

        {loading && !displayedNotes.length ? <p className="niuren-notes-state">正在翻开留言墙…</p> : null}
        {!loading && enabled === false && !usingFallback ? (
          <p className="niuren-notes-state">便利贴墙暂时没有开放，请稍后再来看看。</p>
        ) : null}
        {!loading && (enabled || usingFallback) && displayedNotes.length === 0 ? (
          <p className="niuren-notes-state">
            {nicknameFilter ? `没有找到昵称包含“${nicknameFilter}”的留言。` : "墙上还是空的，来贴下第一句话吧。"}
          </p>
        ) : null}

        {displayedNotes.length ? (
          <div className="niuren-note-board">
            <div className="niuren-note-board-doodles" aria-hidden="true">
              <span className="niuren-note-board-doodle niuren-note-board-doodle-stars" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-shooting-star" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-heart" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-microphone" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-gift" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-play" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-stars-alt" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-heart-alt" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-gift-alt" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-gap-shooting-star" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-gap-heart" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-gap-play" />
              <span className="niuren-note-board-doodle niuren-note-board-doodle-gap-stars" />
            </div>
          <ol ref={noteList} className="niuren-note-list">
            {displayedNotes.map((note, index) => (
              <li
                key={note.id}
                className="is-on-board-page"
                style={{
                  "--board-span": estimateBoardSpan(note, index),
                  "--reveal-delay": `${(index % 3) * 80}ms`,
                } as CSSProperties}
              >
                <article>
                  {note.pinnedAt ? <span className="niuren-note-pinned-badge">置顶</span> : null}
                  <span className="niuren-note-recipient">TO：牛人</span>
                  <p>{note.content}</p>
                  <footer>
                    <div className="niuren-note-meta">
                      <span>{note.nickname}</span>
                      <time dateTime={note.createdAt}>{formatNoteDate(note.createdAt)}</time>
                    </div>
                    <button
                      type="button"
                      className={`niuren-note-like${note.likedByViewer ? " is-liked" : ""}${poppingLikeIds.has(note.id) ? " is-popping" : ""}`}
                      aria-label={`${note.likedByViewer ? "取消点赞" : "点赞"}，当前 ${note.likeCount} 个赞`}
                      aria-pressed={note.likedByViewer}
                      aria-busy={likingIds.has(note.id)}
                      disabled={likingIds.has(note.id)}
                      onClick={() => void toggleLike(note)}
                      onAnimationEnd={() => setPoppingLikeIds((current) => {
                        const next = new Set(current);
                        next.delete(note.id);
                        return next;
                      })}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                      </svg>
                      <span>{note.likeCount}</span>
                    </button>
                  </footer>
                </article>
              </li>
            ))}
          </ol>
          </div>
        ) : null}
      </section>
    </div>
  );
}
