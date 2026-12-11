"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  formatDurationSeconds,
  formatPlatformLabel,
  type CinemaClip,
  type CinemaClipSort,
  type CinemaClipStatus,
  type CinemaGame,
  type CinemaSubmission,
  type CinemaSubmissionStatus,
} from "@/lib/cinema/types";

type ActiveTab = "clips" | "games" | "submissions";

type GameFormState = {
  id: string;
  name: string;
  slug: string;
  slugTouched: boolean;
  coverUrl: string;
  description: string;
  sortOrder: number;
  isVisible: boolean;
};

type ClipFormState = {
  id: string;
  gameId: string;
  sourceUrl: string;
  title: string;
  author: string;
  coverUrl: string;
  partLabel: string;
  duration: string;
  liveDate: string;
  sourcePublishedAt: string;
  description: string;
  status: CinemaClipStatus;
};

type ResolveResponse = {
  video?: {
    platform: "bilibili";
    externalId: string;
    part: number;
    sourceUrl: string;
  };
  metadataFetched?: boolean;
  warning?: string | null;
  title?: string | null;
  author?: string | null;
  durationSeconds?: number | null;
  sourcePublishedAt?: string | null;
  coverUrl?: string | null;
  totalParts?: number | null;
  partTitle?: string | null;
  duplicate?: {
    id: string;
    title: string;
    gameName: string;
    status: CinemaClipStatus;
  } | null;
  error?: string;
};

const emptyGameForm = (): GameFormState => ({
  id: "",
  name: "",
  slug: "",
  slugTouched: false,
  coverUrl: "",
  description: "",
  sortOrder: 0,
  isVisible: true,
});

const emptyClipForm = (defaultGameId = ""): ClipFormState => ({
  id: "",
  gameId: defaultGameId,
  sourceUrl: "",
  title: "",
  author: "",
  coverUrl: "",
  partLabel: "P1",
  duration: "",
  liveDate: "",
  sourcePublishedAt: "",
  description: "",
  status: "draft",
});

function suggestSlug(name: string): string {
  const ascii = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return ascii;
}

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}

function fromLocalDateTimeInput(value: string): string | null {
  if (!value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function statusText(status: CinemaClipStatus): string {
  switch (status) {
    case "published": return "已发布";
    case "hidden": return "已隐藏";
    case "draft": return "草稿";
  }
}

function submissionStatusText(status: CinemaSubmissionStatus): string {
  switch (status) {
    case "pending": return "待审核";
    case "reviewed": return "已处理";
    case "rejected": return "已忽略";
  }
}

export function CinemaManager() {
  const [tab, setTab] = useState<ActiveTab>("clips");
  const [games, setGames] = useState<CinemaGame[]>([]);
  const [gamesLoading, setGamesLoading] = useState(true);
  const [submissions, setSubmissions] = useState<CinemaSubmission[]>([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(true);
  const [submissionStatus, setSubmissionStatus] = useState<CinemaSubmissionStatus | "all">("pending");

  const [clips, setClips] = useState<CinemaClip[]>([]);
  const [clipsLoading, setClipsLoading] = useState(true);
  const [clipsTotal, setClipsTotal] = useState(0);
  const [clipsPage, setClipsPage] = useState(1);
  const [clipsTotalPages, setClipsTotalPages] = useState(1);
  const [filterGameId, setFilterGameId] = useState("");
  const [filterStatus, setFilterStatus] = useState<CinemaClipStatus | "all">("all");
  const [filterSort, setFilterSort] = useState<CinemaClipSort>("latest");
  const [filterQuery, setFilterQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");

  const [gameForm, setGameForm] = useState<GameFormState>(emptyGameForm);
  const [clipForm, setClipForm] = useState<ClipFormState>(() => emptyClipForm());
  const [manualEdited, setManualEdited] = useState<{ title: boolean; author: boolean; duration: boolean; coverUrl: boolean }>({
    title: false,
    author: false,
    duration: false,
    coverUrl: false,
  });

  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [notice, setNotice] = useState<{ type: "info" | "warning" | "error"; text: string } | null>(null);

  const loadGames = useCallback(async () => {
    setGamesLoading(true);
    try {
      const response = await fetch("/api/manage/cinema/games", { cache: "no-store" });
      const payload = await response.json() as { games?: CinemaGame[]; error?: string };
      if (!response.ok || !payload.games) throw new Error(payload.error || "游戏列表读取失败。");
      setGames(payload.games);
      setClipForm((current) => (!current.gameId && payload.games!.length ? { ...current, gameId: payload.games![0].id } : current));
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "游戏列表读取失败。" });
    } finally {
      setGamesLoading(false);
    }
  }, []);

  const loadClips = useCallback(async () => {
    setClipsLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterGameId) params.set("gameId", filterGameId);
      if (filterStatus !== "all") params.set("status", filterStatus);
      params.set("sort", filterSort);
      if (appliedQuery) params.set("q", appliedQuery);
      params.set("page", String(clipsPage));

      const response = await fetch(`/api/manage/cinema/clips?${params.toString()}`, { cache: "no-store" });
      const payload = await response.json() as {
        items?: CinemaClip[];
        total?: number;
        page?: number;
        totalPages?: number;
        error?: string;
      };
      if (!response.ok || !payload.items) throw new Error(payload.error || "切片列表读取失败。");
      setClips(payload.items);
      setClipsTotal(payload.total ?? 0);
      setClipsTotalPages(payload.totalPages ?? 1);
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "切片列表读取失败。" });
    } finally {
      setClipsLoading(false);
    }
  }, [filterGameId, filterStatus, filterSort, appliedQuery, clipsPage]);

  const loadSubmissions = useCallback(async () => {
    setSubmissionsLoading(true);
    try {
      const params = new URLSearchParams({ status: submissionStatus });
      const response = await fetch(`/api/manage/cinema/submissions?${params}`, { cache: "no-store" });
      const payload = await response.json() as { items?: CinemaSubmission[]; error?: string };
      if (!response.ok || !payload.items) throw new Error(payload.error || "投稿列表读取失败。");
      setSubmissions(payload.items);
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "投稿列表读取失败。" });
    } finally {
      setSubmissionsLoading(false);
    }
  }, [submissionStatus]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadGames(), 0);
    return () => window.clearTimeout(timer);
  }, [loadGames]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadClips(), 0);
    return () => window.clearTimeout(timer);
  }, [loadClips]);

  useEffect(() => {
    if (tab !== "submissions") return;
    const timer = window.setTimeout(() => void loadSubmissions(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSubmissions, tab]);

  async function uploadCover(file: File, target: "game" | "clip") {
    if (busy || uploadingCover) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      setNotice({ type: "error", text: "请选择 5MB 以内的 JPG、PNG 或 WebP 图片。" });
      return;
    }
    setUploadingCover(true);
    setNotice(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await fetch("/api/manage/cinema/covers", { method: "POST", body: form });
      const payload = await response.json() as { url?: string; error?: string };
      if (!response.ok || !payload.url) throw new Error(payload.error || "封面上传失败。");
      if (target === "game") {
        setGameForm((current) => ({ ...current, coverUrl: payload.url! }));
      } else {
        setClipForm((current) => ({ ...current, coverUrl: payload.url! }));
        setManualEdited((current) => ({ ...current, coverUrl: true }));
      }
      setNotice({ type: "info", text: "封面已上传并转为站内 WebP，请点击保存生效。" });
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "封面上传失败。" });
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleSaveGame(event: FormEvent) {
    event.preventDefault();
    if (busy || uploadingCover) return;
    setBusy(true);
    setNotice(null);
    try {
      const url = gameForm.id ? `/api/manage/cinema/games/${gameForm.id}` : "/api/manage/cinema/games";
      const method = gameForm.id ? "PATCH" : "POST";
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: gameForm.name,
          slug: gameForm.slug,
          coverUrl: gameForm.coverUrl || null,
          description: gameForm.description || null,
          sortOrder: Number(gameForm.sortOrder) || 0,
          isVisible: gameForm.isVisible,
        }),
      });
      const payload = await response.json() as { game?: CinemaGame; error?: string };
      if (!response.ok || !payload.game) throw new Error(payload.error || "游戏保存失败。");
      await loadGames();
      setGameForm(emptyGameForm());
      setNotice({ type: "info", text: `游戏「${payload.game.name}」已保存。` });
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "游戏保存失败。" });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteGame(game: CinemaGame) {
    if (busy) return;
    if ((game.totalClipCount ?? 0) > 0) {
      setNotice({
        type: "warning",
        text: `游戏「${game.name}」下仍有 ${game.totalClipCount} 条切片，禁止直接删除。请先隐藏游戏，或先迁移/删除关联切片。`,
      });
      return;
    }
    if (!window.confirm(`确定永久删除游戏「${game.name}」吗？此操作不可撤销。`)) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/manage/cinema/games/${game.id}`, { method: "DELETE" });
      const payload = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.error || "删除游戏失败。");
      if (gameForm.id === game.id) setGameForm(emptyGameForm());
      await loadGames();
      setNotice({ type: "info", text: `已删除游戏「${game.name}」。` });
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "删除游戏失败。" });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleGameVisibility(game: CinemaGame) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/manage/cinema/games/${game.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: game.name,
          slug: game.slug,
          coverUrl: game.coverUrl,
          description: game.description,
          sortOrder: game.sortOrder,
          isVisible: !game.isVisible,
        }),
      });
      const payload = await response.json() as { game?: CinemaGame; error?: string };
      if (!response.ok || !payload.game) throw new Error(payload.error || "切换可见状态失败。");
      await loadGames();
      setNotice({ type: "info", text: `游戏「${payload.game.name}」已设为${payload.game.isVisible ? "前台可见" : "隐藏"}。` });
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "操作失败。" });
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveVideo() {
    if (busy || resolving || !clipForm.sourceUrl.trim()) {
      if (!clipForm.sourceUrl.trim()) setNotice({ type: "error", text: "请先粘贴 B 站视频链接或 BV 号。" });
      return;
    }
    setResolving(true);
    setNotice(null);
    try {
      const response = await fetch("/api/manage/cinema/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: clipForm.sourceUrl.trim(),
          ...(clipForm.id ? { excludeClipId: clipForm.id } : {}),
        }),
      });
      const payload = await response.json() as ResolveResponse;
      if (!response.ok || !payload.video) {
        throw new Error(payload.error || "链接解析失败，请核对后重试或手动粘贴标准 BV 链接。");
      }

      const hasManualOverrides = (manualEdited.title && Boolean(clipForm.title.trim()))
        || (manualEdited.author && Boolean(clipForm.author.trim()))
        || (manualEdited.duration && Boolean(clipForm.duration.trim()))
        || (manualEdited.coverUrl && Boolean(clipForm.coverUrl.trim()));

      let overwriteManual = false;
      if (hasManualOverrides && payload.metadataFetched) {
        overwriteManual = window.confirm("你已经手动修改过部分视频信息，是否用本次解析结果覆盖已修改字段？（点击“取消”仅填充空白字段）");
      }

      setClipForm((current) => ({
        ...current,
        sourceUrl: payload.video!.sourceUrl,
        partLabel: payload.totalParts && payload.totalParts > 1
          ? `P${payload.video!.part} / 共 ${payload.totalParts}P${payload.partTitle ? `（${payload.partTitle}）` : ""}`
          : `P${payload.video!.part}`,
        title: payload.title && (overwriteManual || !manualEdited.title || !current.title.trim())
          ? payload.title
          : current.title,
        author: payload.author !== null && payload.author !== undefined && (overwriteManual || !manualEdited.author || !current.author.trim())
          ? payload.author
          : current.author,
        duration: payload.durationSeconds && (overwriteManual || !manualEdited.duration || !current.duration.trim())
          ? formatDurationSeconds(payload.durationSeconds)
          : current.duration,
        coverUrl: payload.coverUrl && (overwriteManual || !manualEdited.coverUrl || !current.coverUrl.trim())
          ? payload.coverUrl
          : current.coverUrl,
        sourcePublishedAt: payload.sourcePublishedAt
          ? toLocalDateTimeInput(payload.sourcePublishedAt)
          : current.sourcePublishedAt,
      }));

      if (payload.duplicate) {
        setNotice({
          type: "warning",
          text: `提醒：该视频（${payload.video.externalId} P${payload.video.part}）已收录于「${payload.duplicate.gameName}」—「${payload.duplicate.title}」（${statusText(payload.duplicate.status)}），无法重复保存。`,
        });
      } else if (payload.warning) {
        setNotice({ type: "warning", text: payload.warning });
      } else {
        setNotice({ type: "info", text: `已解析并标准化链接（${payload.video.externalId} P${payload.video.part}），请确认所属游戏后保存或发布。` });
      }
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "链接解析失败。" });
    } finally {
      setResolving(false);
    }
  }

  async function saveClipWithStatus(nextStatus: CinemaClipStatus) {
    if (busy || uploadingCover || resolving) return;
    if (!clipForm.gameId) {
      setNotice({ type: "error", text: "请先创建并选择所属游戏。" });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const url = clipForm.id ? `/api/manage/cinema/clips/${clipForm.id}` : "/api/manage/cinema/clips";
      const method = clipForm.id ? "PATCH" : "POST";
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gameId: clipForm.gameId,
          sourceUrl: clipForm.sourceUrl,
          title: clipForm.title,
          coverUrl: clipForm.coverUrl || null,
          author: clipForm.author,
          duration: clipForm.duration.trim() || null,
          liveDate: clipForm.liveDate.trim() || null,
          sourcePublishedAt: fromLocalDateTimeInput(clipForm.sourcePublishedAt),
          description: clipForm.description || null,
          status: nextStatus,
        }),
      });
      const payload = await response.json() as { clip?: CinemaClip; error?: string };
      if (!response.ok || !payload.clip) throw new Error(payload.error || "切片保存失败。");
      await Promise.all([loadClips(), loadGames()]);
      setClipForm(emptyClipForm(clipForm.gameId));
      setManualEdited({ title: false, author: false, duration: false, coverUrl: false });
      setNotice({ type: "info", text: `切片「${payload.clip.title}」已${nextStatus === "published" ? "发布" : nextStatus === "hidden" ? "隐藏" : "保存为草稿"}。` });
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "切片保存失败。" });
    } finally {
      setBusy(false);
    }
  }

  function startEditClip(clip: CinemaClip) {
    setClipForm({
      id: clip.id,
      gameId: clip.gameId,
      sourceUrl: clip.sourceUrl,
      title: clip.title,
      author: clip.author,
      coverUrl: clip.coverUrl ?? "",
      partLabel: `P${clip.part}`,
      duration: formatDurationSeconds(clip.durationSeconds),
      liveDate: clip.liveDate ?? "",
      sourcePublishedAt: toLocalDateTimeInput(clip.sourcePublishedAt),
      description: clip.description ?? "",
      status: clip.status,
    });
    setManualEdited({ title: true, author: true, duration: true, coverUrl: true });
    setTab("clips");
    setNotice(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleQuickClipStatus(clip: CinemaClip, nextStatus: CinemaClipStatus) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/manage/cinema/clips/${clip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gameId: clip.gameId,
          sourceUrl: clip.sourceUrl,
          title: clip.title,
          coverUrl: clip.coverUrl,
          author: clip.author,
          duration: clip.durationSeconds,
          liveDate: clip.liveDate,
          sourcePublishedAt: clip.sourcePublishedAt,
          description: clip.description,
          status: nextStatus,
        }),
      });
      const payload = await response.json() as { clip?: CinemaClip; error?: string };
      if (!response.ok || !payload.clip) throw new Error(payload.error || "更新切片状态失败。");
      await Promise.all([loadClips(), loadGames()]);
      setNotice({ type: "info", text: `切片「${clip.title}」已更新为${statusText(nextStatus)}。` });
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "更新切片状态失败。" });
    } finally {
      setBusy(false);
    }
  }

  async function reviewSubmission(submission: CinemaSubmission, status: "reviewed" | "rejected") {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/manage/cinema/submissions/${submission.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const payload = await response.json() as { submission?: CinemaSubmission; error?: string };
      if (!response.ok || !payload.submission) throw new Error(payload.error || "投稿状态更新失败。");
      await loadSubmissions();
      setNotice({ type: "info", text: `投稿「${submission.gameName}」已标记为${submissionStatusText(status)}。` });
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "投稿状态更新失败。" });
    } finally {
      setBusy(false);
    }
  }

  function adoptSubmission(submission: CinemaSubmission) {
    const matchedGame = games.find((game) => game.name.trim().toLowerCase() === submission.gameName.trim().toLowerCase());
    setClipForm({ ...emptyClipForm(matchedGame?.id ?? ""), sourceUrl: submission.sourceUrl, status: "draft" });
    setManualEdited({ title: false, author: false, duration: false, coverUrl: false });
    if (matchedGame) {
      setTab("clips");
      setNotice({ type: "info", text: `已带入「${submission.gameName}」投稿链接，请解析并确认后保存为草稿。` });
    } else {
      setGameForm({
        ...emptyGameForm(),
        name: submission.gameName,
        slug: suggestSlug(submission.gameName),
      });
      setTab("games");
      setNotice({ type: "warning", text: `还没有「${submission.gameName}」游戏分类。请先创建分类，投稿链接已保留在切片录入表单中。` });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleDeleteClip(clip: CinemaClip) {
    if (busy) return;
    if (!window.confirm(`确定永久删除切片「${clip.title}」吗？此操作不可撤销。`)) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/manage/cinema/clips/${clip.id}`, { method: "DELETE" });
      const payload = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.error || "删除切片失败。");
      if (clipForm.id === clip.id) setClipForm(emptyClipForm(games[0]?.id ?? ""));
      await Promise.all([loadClips(), loadGames()]);
      setNotice({ type: "info", text: `已删除切片「${clip.title}」。` });
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "删除切片失败。" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cinema-admin">
      <div className="cinema-admin-tabs" role="tablist" aria-label="放映厅管理切换">
        <div className="cinema-admin-tab-group">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "clips"}
            className={`cinema-admin-tab${tab === "clips" ? " is-active" : ""}`}
            onClick={() => setTab("clips")}
          >
            切片管理（{clipsTotal}）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "games"}
            className={`cinema-admin-tab${tab === "games" ? " is-active" : ""}`}
            onClick={() => setTab("games")}
          >
            游戏管理（{games.length}）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "submissions"}
            className={`cinema-admin-tab${tab === "submissions" ? " is-active" : ""}`}
            onClick={() => setTab("submissions")}
          >
            用户投稿（{submissions.length}）
          </button>
        </div>
        <a className="cinema-admin-btn" href="/cinema" target="_blank" rel="noopener noreferrer">
          查看前台放映厅 ↗
        </a>
      </div>

      {notice ? (
        <p className={`cinema-admin-notice${notice.type === "error" ? " is-error" : notice.type === "warning" ? " is-warning" : ""}`} role="status">
          {notice.text}
        </p>
      ) : null}

      {tab === "clips" ? (
        <>
          <section className="cinema-admin-panel" aria-label="录入或编辑直播切片">
            <div className="cinema-admin-panel-head">
              <h2>{clipForm.id ? "编辑直播切片" : "新增直播切片"}</h2>
              {clipForm.id ? (
                <button
                  type="button"
                  className="cinema-admin-btn"
                  disabled={busy}
                  onClick={() => {
                    setClipForm(emptyClipForm(games[0]?.id ?? ""));
                    setManualEdited({ title: false, author: false, duration: false, coverUrl: false });
                    setNotice(null);
                  }}
                >
                  取消编辑，改为新建
                </button>
              ) : null}
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void saveClipWithStatus(clipForm.status);
              }}
            >
              <div className="cinema-admin-resolve-row">
                <label className="cinema-admin-field">
                  <span>B 站视频链接或 BV 号 *</span>
                  <input
                    type="text"
                    required
                    maxLength={1000}
                    placeholder="支持 https://www.bilibili.com/video/BV.../?p=2、纯 BV 号或 b23.tv 短链"
                    value={clipForm.sourceUrl}
                    onChange={(event) => setClipForm((current) => ({ ...current, sourceUrl: event.target.value }))}
                  />
                  <small>当前分 P：{clipForm.partLabel}（短链解析失败时请在浏览器打开后粘贴标准 BV 链接）</small>
                </label>
                <button
                  type="button"
                  className="cinema-admin-btn is-primary"
                  disabled={busy || resolving}
                  onClick={() => void handleResolveVideo()}
                >
                  {resolving ? "正在解析…" : "解析并填充"}
                </button>
              </div>

              <div className="cinema-admin-form-grid" style={{ marginTop: 14 }}>
                <label className="cinema-admin-field">
                  <span>所属游戏 *</span>
                  <select
                    required
                    value={clipForm.gameId}
                    onChange={(event) => setClipForm((current) => ({ ...current, gameId: event.target.value }))}
                  >
                    {games.length === 0 ? <option value="">请先在“游戏管理”中创建游戏</option> : null}
                    {games.map((game) => (
                      <option key={game.id} value={game.id}>
                        {game.name}{game.isVisible ? "" : "（已隐藏）"}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="cinema-admin-field">
                  <span>原作者（UP 主）</span>
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="选填，可自动解析或手动输入"
                    value={clipForm.author}
                    onChange={(event) => {
                      setManualEdited((current) => ({ ...current, author: true }));
                      setClipForm((current) => ({ ...current, author: event.target.value }));
                    }}
                  />
                </label>

                <label className="cinema-admin-field is-wide">
                  <span>视频标题 *</span>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    placeholder="请填写直播切片标题"
                    value={clipForm.title}
                    onChange={(event) => {
                      setManualEdited((current) => ({ ...current, title: true }));
                      setClipForm((current) => ({ ...current, title: event.target.value }));
                    }}
                  />
                </label>

                <label className="cinema-admin-field">
                  <span>视频时长（MM:SS 或 HH:MM:SS）</span>
                  <input
                    type="text"
                    maxLength={20}
                    placeholder="例如 12:34 或 1:05:20，可留空"
                    value={clipForm.duration}
                    onChange={(event) => {
                      setManualEdited((current) => ({ ...current, duration: true }));
                      setClipForm((current) => ({ ...current, duration: event.target.value }));
                    }}
                  />
                </label>

                <label className="cinema-admin-field">
                  <span>原直播日期（选填）</span>
                  <input
                    type="date"
                    value={clipForm.liveDate}
                    onChange={(event) => setClipForm((current) => ({ ...current, liveDate: event.target.value }))}
                  />
                  <small>不清楚直播日期请留空，切勿用视频发布时间冒充。</small>
                </label>

                <label className="cinema-admin-field">
                  <span>原视频发布时间（选填）</span>
                  <input
                    type="datetime-local"
                    value={clipForm.sourcePublishedAt}
                    onChange={(event) => setClipForm((current) => ({ ...current, sourcePublishedAt: event.target.value }))}
                  />
                </label>

                <label className="cinema-admin-field">
                  <span>当前状态</span>
                  <select
                    value={clipForm.status}
                    onChange={(event) => setClipForm((current) => ({ ...current, status: event.target.value as CinemaClipStatus }))}
                  >
                    <option value="draft">草稿（前台不可见）</option>
                    <option value="published">已发布（前台可见）</option>
                    <option value="hidden">已隐藏（前台不可见）</option>
                  </select>
                </label>

                <div className="cinema-admin-field is-wide">
                  <span>视频封面（站内 WebP 持久存储，16:9 展示）</span>
                  <div className="cinema-admin-cover-row">
                    <div className="cinema-admin-cover-preview">
                      {clipForm.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={clipForm.coverUrl} alt="切片封面预览" />
                      ) : (
                        <span>未设置封面</span>
                      )}
                    </div>
                    <div className="cinema-admin-actions">
                      <label className="cinema-admin-btn">
                        {uploadingCover ? "上传中…" : "手动上传封面"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          hidden
                          disabled={busy || uploadingCover}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (file) void uploadCover(file, "clip");
                          }}
                        />
                      </label>
                      {clipForm.coverUrl ? (
                        <button
                          type="button"
                          className="cinema-admin-btn"
                          disabled={busy}
                          onClick={() => setClipForm((current) => ({ ...current, coverUrl: "" }))}
                        >
                          清除封面
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <label className="cinema-admin-field is-wide">
                  <span>切片备注（选填）</span>
                  <textarea
                    maxLength={500}
                    placeholder="可记录切片背景或补充说明"
                    value={clipForm.description}
                    onChange={(event) => setClipForm((current) => ({ ...current, description: event.target.value }))}
                  />
                </label>
              </div>

              <div className="cinema-admin-actions" style={{ marginTop: 16 }}>
                <button
                  type="button"
                  className="cinema-admin-btn"
                  disabled={busy || uploadingCover || resolving}
                  onClick={() => void saveClipWithStatus("draft")}
                >
                  保存草稿
                </button>
                <button
                  type="button"
                  className="cinema-admin-btn is-primary"
                  disabled={busy || uploadingCover || resolving}
                  onClick={() => void saveClipWithStatus("published")}
                >
                  {clipForm.id ? "保存并发布" : "直接发布"}
                </button>
                {clipForm.id ? (
                  <button
                    type="button"
                    className="cinema-admin-btn"
                    disabled={busy || uploadingCover || resolving}
                    onClick={() => void saveClipWithStatus("hidden")}
                  >
                    设为隐藏
                  </button>
                ) : null}
              </div>
            </form>
          </section>

          <section className="cinema-admin-panel" aria-label="切片列表">
            <div className="cinema-admin-panel-head">
              <h2>切片列表（共 {clipsTotal} 条）</h2>
              <form
                className="cinema-admin-filters"
                onSubmit={(event) => {
                  event.preventDefault();
                  setClipsPage(1);
                  setAppliedQuery(filterQuery.trim());
                }}
              >
                <select
                  aria-label="按游戏筛选"
                  value={filterGameId}
                  onChange={(event) => {
                    setFilterGameId(event.target.value);
                    setClipsPage(1);
                  }}
                >
                  <option value="">全部游戏</option>
                  {games.map((game) => (
                    <option key={game.id} value={game.id}>{game.name}</option>
                  ))}
                </select>
                <select
                  aria-label="按状态筛选"
                  value={filterStatus}
                  onChange={(event) => {
                    setFilterStatus(event.target.value as CinemaClipStatus | "all");
                    setClipsPage(1);
                  }}
                >
                  <option value="all">全部状态</option>
                  <option value="published">已发布</option>
                  <option value="draft">草稿</option>
                  <option value="hidden">已隐藏</option>
                </select>
                <select
                  aria-label="排序方式"
                  value={filterSort}
                  onChange={(event) => {
                    setFilterSort(event.target.value as CinemaClipSort);
                    setClipsPage(1);
                  }}
                >
                  <option value="latest">最近收录</option>
                  <option value="oldest">最早收录</option>
                  <option value="live_date">原直播日期</option>
                  <option value="source_published">原视频发布时间</option>
                </select>
                <input
                  type="search"
                  placeholder="搜索标题 / 作者 / BV号"
                  value={filterQuery}
                  onChange={(event) => setFilterQuery(event.target.value)}
                />
                <button type="submit" className="cinema-admin-btn">筛选</button>
              </form>
            </div>

            {clipsLoading ? (
              <p>正在加载切片列表…</p>
            ) : clips.length === 0 ? (
              <p>当前筛选条件下暂无切片。</p>
            ) : (
              <div className="cinema-admin-table-wrap">
                <table className="cinema-admin-table">
                  <thead>
                    <tr>
                      <th>封面</th>
                      <th>标题 / 链接</th>
                      <th>游戏</th>
                      <th>作者 / 平台</th>
                      <th>分 P</th>
                      <th>状态</th>
                      <th>收录时间</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clips.map((clip) => (
                      <tr key={clip.id}>
                        <td>
                          <div className="cinema-admin-thumb">
                            {clip.coverUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={clip.coverUrl} alt="" loading="lazy" />
                            ) : (
                              <span>无封面</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <strong>{clip.title}</strong>
                          <div style={{ fontSize: "0.78rem", color: "#786753", marginTop: 2 }}>
                            <a href={clip.sourceUrl} target="_blank" rel="noopener noreferrer">
                              {clip.externalId}{clip.part > 1 ? ` · P${clip.part}` : ""} ↗
                            </a>
                            {clip.durationSeconds ? ` · ${formatDurationSeconds(clip.durationSeconds)}` : ""}
                            {clip.liveDate ? ` · 直播 ${clip.liveDate}` : ""}
                          </div>
                        </td>
                        <td>{clip.gameName}</td>
                        <td>
                          <div>{clip.author || "未填写"}</div>
                          <div style={{ fontSize: "0.76rem", color: "#786753" }}>{formatPlatformLabel(clip.platform)}</div>
                        </td>
                        <td>P{clip.part}</td>
                        <td>
                          <span className={`cinema-admin-badge is-${clip.status}`}>{statusText(clip.status)}</span>
                        </td>
                        <td style={{ whiteSpace: "nowrap", fontSize: "0.8rem" }}>
                          {clip.publishedAt ? new Date(clip.publishedAt).toLocaleString("zh-CN") : "未发布"}
                        </td>
                        <td>
                          <div className="cinema-admin-actions">
                            <button type="button" className="cinema-admin-btn" disabled={busy} onClick={() => startEditClip(clip)}>编辑</button>
                            {clip.status !== "published" ? (
                              <button type="button" className="cinema-admin-btn is-primary" disabled={busy} onClick={() => void handleQuickClipStatus(clip, "published")}>发布</button>
                            ) : (
                              <button type="button" className="cinema-admin-btn" disabled={busy} onClick={() => void handleQuickClipStatus(clip, "hidden")}>隐藏</button>
                            )}
                            <button type="button" className="cinema-admin-btn is-danger" disabled={busy} onClick={() => void handleDeleteClip(clip)}>删除</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="cinema-admin-pagination">
              <span>第 {clipsPage} / {clipsTotalPages} 页（共 {clipsTotal} 条）</span>
              <div className="cinema-admin-actions">
                <button
                  type="button"
                  className="cinema-admin-btn"
                  disabled={clipsPage <= 1 || clipsLoading}
                  onClick={() => setClipsPage((p) => Math.max(1, p - 1))}
                >
                  上一页
                </button>
                <button
                  type="button"
                  className="cinema-admin-btn"
                  disabled={clipsPage >= clipsTotalPages || clipsLoading}
                  onClick={() => setClipsPage((p) => Math.min(clipsTotalPages, p + 1))}
                >
                  下一页
                </button>
              </div>
            </div>
          </section>
        </>
      ) : tab === "submissions" ? (
        <section className="cinema-admin-panel" aria-label="用户投稿审核">
          <div className="cinema-admin-panel-head">
            <div>
              <h2>用户切片投稿</h2>
              <p style={{ margin: "4px 0 0", color: "#786753", fontSize: "0.84rem" }}>
                用户只提交游戏名和视频链接。带入切片录入后可解析标题、作者和封面，最终是否发布仍由管理员确认。
              </p>
            </div>
            <div className="cinema-admin-filters">
              <label className="sr-only" htmlFor="cinema-submission-status">投稿状态</label>
              <select
                id="cinema-submission-status"
                value={submissionStatus}
                onChange={(event) => setSubmissionStatus(event.target.value as CinemaSubmissionStatus | "all")}
              >
                <option value="pending">待审核</option>
                <option value="reviewed">已处理</option>
                <option value="rejected">已忽略</option>
                <option value="all">全部</option>
              </select>
              <button type="button" className="cinema-admin-btn" disabled={submissionsLoading} onClick={() => void loadSubmissions()}>
                刷新
              </button>
            </div>
          </div>
          {submissionsLoading ? (
            <p>正在读取投稿…</p>
          ) : submissions.length === 0 ? (
            <p>当前筛选下没有用户投稿。</p>
          ) : (
            <div className="cinema-admin-table-wrap">
              <table className="cinema-admin-table">
                <thead>
                  <tr>
                    <th>游戏名</th>
                    <th>视频链接</th>
                    <th>状态</th>
                    <th>提交时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {submissions.map((submission) => (
                    <tr key={submission.id}>
                      <td><strong>{submission.gameName}</strong></td>
                      <td>
                        <a href={submission.sourceUrl} target="_blank" rel="noopener noreferrer">
                          {submission.externalId}{submission.part > 1 ? ` · P${submission.part}` : ""} ↗
                        </a>
                      </td>
                      <td>
                        <span className={`cinema-admin-badge is-${submission.status}`}>
                          {submissionStatusText(submission.status)}
                        </span>
                        {submission.reviewedAt ? (
                          <div style={{ marginTop: 2, color: "#786753", fontSize: "0.75rem" }}>
                            {submission.reviewedBy}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ whiteSpace: "nowrap", fontSize: "0.8rem" }}>
                        {new Date(submission.createdAt).toLocaleString("zh-CN")}
                      </td>
                      <td>
                        <div className="cinema-admin-actions">
                          <button type="button" className="cinema-admin-btn is-primary" disabled={busy} onClick={() => adoptSubmission(submission)}>
                            带入录入
                          </button>
                          {submission.status === "pending" ? (
                            <>
                              <button type="button" className="cinema-admin-btn" disabled={busy} onClick={() => void reviewSubmission(submission, "reviewed")}>
                                已处理
                              </button>
                              <button type="button" className="cinema-admin-btn is-danger" disabled={busy} onClick={() => void reviewSubmission(submission, "rejected")}>
                                忽略
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="cinema-admin-panel" aria-label="新增或编辑游戏分类">
            <div className="cinema-admin-panel-head">
              <h2>{gameForm.id ? "编辑游戏分类" : "新建游戏分类"}</h2>
              {gameForm.id ? (
                <button type="button" className="cinema-admin-btn" disabled={busy} onClick={() => setGameForm(emptyGameForm())}>
                  取消编辑，改为新建
                </button>
              ) : null}
            </div>
            <form onSubmit={(event) => void handleSaveGame(event)}>
              <div className="cinema-admin-form-grid">
                <label className="cinema-admin-field">
                  <span>游戏名称 *</span>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    placeholder="例如 绝地求生 / 恐怖游戏之夜"
                    value={gameForm.name}
                    onChange={(event) => {
                      const nextName = event.target.value;
                      setGameForm((current) => ({
                        ...current,
                        name: nextName,
                        slug: current.slugTouched || current.id ? current.slug : suggestSlug(nextName),
                      }));
                    }}
                  />
                </label>

                <label className="cinema-admin-field">
                  <span>URL Slug *</span>
                  <input
                    type="text"
                    required
                    maxLength={64}
                    pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                    placeholder="例如 pubg、minecraft、horror-night"
                    value={gameForm.slug}
                    onChange={(event) => setGameForm((current) => ({
                      ...current,
                      slug: event.target.value.toLowerCase(),
                      slugTouched: true,
                    }))}
                  />
                  <small>仅支持小写字母、数字与连字符（决定 /cinema/game/[slug] 路径）。</small>
                </label>

                <label className="cinema-admin-field">
                  <span>手动排序（数字越小越靠前）</span>
                  <input
                    type="number"
                    value={gameForm.sortOrder}
                    onChange={(event) => setGameForm((current) => ({ ...current, sortOrder: Number(event.target.value) || 0 }))}
                  />
                </label>

                <div className="cinema-admin-field" style={{ alignContent: "center" }}>
                  <label className="cinema-admin-checkbox">
                    <input
                      type="checkbox"
                      checked={gameForm.isVisible}
                      onChange={(event) => setGameForm((current) => ({ ...current, isVisible: event.target.checked }))}
                    />
                    <span>前台可见（至少有 1 条已发布切片时在前台展示）</span>
                  </label>
                </div>

                <div className="cinema-admin-field is-wide">
                  <span>游戏封面（建议 3:4 竖版比例，站内 WebP 存储）</span>
                  <div className="cinema-admin-cover-row">
                    <div className="cinema-admin-cover-preview is-portrait">
                      {gameForm.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={gameForm.coverUrl} alt="游戏封面预览" />
                      ) : (
                        <span>未设置</span>
                      )}
                    </div>
                    <div className="cinema-admin-actions">
                      <label className="cinema-admin-btn">
                        {uploadingCover ? "上传中…" : "上传游戏封面"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          hidden
                          disabled={busy || uploadingCover}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (file) void uploadCover(file, "game");
                          }}
                        />
                      </label>
                      {gameForm.coverUrl ? (
                        <button
                          type="button"
                          className="cinema-admin-btn"
                          disabled={busy}
                          onClick={() => setGameForm((current) => ({ ...current, coverUrl: "" }))}
                        >
                          清除封面
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <label className="cinema-admin-field is-wide">
                  <span>游戏简介（选填）</span>
                  <textarea
                    maxLength={500}
                    placeholder="展示在游戏详情页顶部，选填"
                    value={gameForm.description}
                    onChange={(event) => setGameForm((current) => ({ ...current, description: event.target.value }))}
                  />
                </label>
              </div>

              <div className="cinema-admin-actions" style={{ marginTop: 16 }}>
                <button type="submit" className="cinema-admin-btn is-primary" disabled={busy || uploadingCover}>
                  {busy ? "正在保存…" : gameForm.id ? "保存修改" : "创建游戏"}
                </button>
              </div>
            </form>
          </section>

          <section className="cinema-admin-panel" aria-label="游戏列表">
            <div className="cinema-admin-panel-head">
              <h2>游戏列表（按 sort_order 升序排列）</h2>
            </div>
            {gamesLoading ? (
              <p>正在加载游戏列表…</p>
            ) : games.length === 0 ? (
              <p>还没有游戏分类，请先新建游戏。</p>
            ) : (
              <div className="cinema-admin-table-wrap">
                <table className="cinema-admin-table">
                  <thead>
                    <tr>
                      <th>封面</th>
                      <th>名称 / Slug</th>
                      <th>排序</th>
                      <th>可见性</th>
                      <th>切片数（已发布 / 全部）</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {games.map((game) => (
                      <tr key={game.id}>
                        <td>
                          <div className="cinema-admin-thumb is-portrait">
                            {game.coverUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={game.coverUrl} alt="" loading="lazy" />
                            ) : (
                              <span>无</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <strong>{game.name}</strong>
                          <div style={{ fontSize: "0.78rem", color: "#786753" }}>/cinema/game/{game.slug}</div>
                        </td>
                        <td>{game.sortOrder}</td>
                        <td>
                          <span className={`cinema-admin-badge ${game.isVisible ? "is-published" : "is-hidden"}`}>
                            {game.isVisible ? "可见" : "隐藏"}
                          </span>
                          {game.isVisible && game.publishedClipCount === 0 ? (
                            <div style={{ fontSize: "0.74rem", color: "#8a5a1f", marginTop: 2 }}>暂无已发布切片（前台隐藏）</div>
                          ) : null}
                        </td>
                        <td>
                          <strong>{game.publishedClipCount}</strong> / {game.totalClipCount ?? 0}
                        </td>
                        <td>
                          <div className="cinema-admin-actions">
                            <button
                              type="button"
                              className="cinema-admin-btn"
                              disabled={busy}
                              onClick={() => {
                                setGameForm({
                                  id: game.id,
                                  name: game.name,
                                  slug: game.slug,
                                  slugTouched: true,
                                  coverUrl: game.coverUrl ?? "",
                                  description: game.description ?? "",
                                  sortOrder: game.sortOrder,
                                  isVisible: game.isVisible,
                                });
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }}
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              className="cinema-admin-btn"
                              disabled={busy}
                              onClick={() => void handleToggleGameVisibility(game)}
                            >
                              {game.isVisible ? "隐藏" : "显示"}
                            </button>
                            <button
                              type="button"
                              className="cinema-admin-btn is-danger"
                              disabled={busy || (game.totalClipCount ?? 0) > 0}
                              title={(game.totalClipCount ?? 0) > 0 ? "存在关联切片，禁止直接删除" : "删除游戏"}
                              onClick={() => void handleDeleteGame(game)}
                            >
                              删除
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
