"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Film, Search, X } from "lucide-react";
import type {
  CinemaClipSort,
  CinemaPagedResult,
  CinemaPublicClip,
  CinemaPublicGame,
} from "@/lib/cinema/types";
import { CinemaClipCard } from "./cinema-clip-card";

type CinemaGameDetailProps = {
  game: CinemaPublicGame;
  allGames: CinemaPublicGame[];
  clips: CinemaPagedResult<CinemaPublicClip>;
  query: string;
  sort: CinemaClipSort;
};

function buildGameUrl(
  slug: string,
  params: { q?: string; sort?: CinemaClipSort; page?: number } = {},
) {
  const sp = new URLSearchParams();
  if (params.q && params.q.trim()) sp.set("q", params.q.trim());
  if (params.sort && params.sort !== "latest") sp.set("sort", params.sort);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return qs ? `/cinema/game/${slug}?${qs}` : `/cinema/game/${slug}`;
}

export function CinemaGameDetail({
  game,
  allGames,
  clips,
  query,
  sort,
}: CinemaGameDetailProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(query);
  const [coverError, setCoverError] = useState(false);

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    router.push(buildGameUrl(game.slug, { q: searchInput.trim(), sort, page: 1 }));
  }

  function handleClearSearch() {
    setSearchInput("");
    router.push(buildGameUrl(game.slug, { sort, page: 1 }));
  }

  return (
    <div className="shell page-shell cinema-page">
      {/* 移动端：顶部返回 + 横向可滚动游戏分类标签（完全独立于全局覆盖式 SiteDrawer） */}
      <div className="cinema-mobile-nav" aria-label="移动端游戏切换">
        <div>
          <Link href="/cinema" className="cinema-back-link">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>返回游戏收藏馆</span>
          </Link>
        </div>
        <nav className="cinema-mobile-chips" aria-label="游戏分类目录">
          {allGames.map((item) => {
            const active = item.slug === game.slug;
            return (
              <Link
                key={item.id}
                href={`/cinema/game/${item.slug}`}
                aria-current={active ? "page" : undefined}
                className={`cinema-mobile-chip${active ? " is-active" : ""}`}
              >
                <span>{item.name}</span>
                <small>{item.publishedClipCount}</small>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="cinema-detail-layout">
        {/* PC 端：内容区左侧游戏分类侧栏 */}
        <aside className="cinema-sidebar" aria-label="游戏分类目录">
          <Link href="/cinema" className="cinema-back-link">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>返回游戏收藏馆</span>
          </Link>
          <p className="cinema-sidebar-heading">全部游戏（{allGames.length}）</p>
          <ul className="cinema-sidebar-list">
            {allGames.map((item) => {
              const active = item.slug === game.slug;
              return (
                <li key={item.id}>
                  <Link
                    href={`/cinema/game/${item.slug}`}
                    aria-current={active ? "page" : undefined}
                    className={`cinema-sidebar-item${active ? " is-active" : ""}`}
                  >
                    <span title={item.name}>{item.name}</span>
                    <small>{item.publishedClipCount}</small>
                  </Link>
                </li>
              );
            })}
          </ul>
        </aside>

        <div className="cinema-detail-main">
          <header className="cinema-game-header">
            <div className="cinema-game-header-cover">
              {game.coverUrl && !coverError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={game.coverUrl}
                  alt={game.name}
                  onError={() => setCoverError(true)}
                />
              ) : (
                <div className="cinema-cover-fallback" aria-hidden="true">
                  <Film size={24} strokeWidth={1.6} />
                </div>
              )}
            </div>
            <div className="cinema-game-header-info">
              <h1>{game.name}</h1>
              {game.description ? <p>{game.description}</p> : null}
              <span className="cinema-game-header-stat">已收录 {game.publishedClipCount} 条直播切片</span>
            </div>
          </header>

          <div className="cinema-toolbar">
            <form className="cinema-search-bar" role="search" onSubmit={handleSearch}>
              <Search className="cinema-search-icon" size={16} aria-hidden="true" />
              <input
                type="search"
                aria-label={`在${game.name}中搜索切片`}
                placeholder={`在「${game.name}」中搜索标题或 UP 主……`}
                value={searchInput}
                maxLength={100}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              {searchInput || query ? (
                <button type="button" className="cinema-search-clear" aria-label="清除搜索" onClick={handleClearSearch}>
                  <X size={15} aria-hidden="true" />
                </button>
              ) : null}
              <button type="submit" className="cinema-search-submit">搜索</button>
            </form>

            <div className="cinema-controls">
              <label>
                <span className="sr-only">切片排序</span>
                <select
                  className="cinema-select"
                  value={sort}
                  onChange={(event) =>
                    router.push(buildGameUrl(game.slug, { q: query, sort: event.target.value as CinemaClipSort, page: 1 }))
                  }
                >
                  <option value="latest">最近收录</option>
                  <option value="oldest">最早收录</option>
                  <option value="live_date">原直播日期</option>
                  <option value="source_published">原视频发布时间</option>
                </select>
              </label>
            </div>
          </div>

          {clips.items.length > 0 ? (
            <>
              <div className="cinema-clip-grid">
                {clips.items.map((clip) => (
                  <CinemaClipCard key={clip.id} clip={clip} showGameName={false} />
                ))}
              </div>

              {clips.totalPages > 1 ? (
                <nav className="cinema-pagination" aria-label="切片列表分页">
                  <span>第 {clips.page} / {clips.totalPages} 页（共 {clips.total} 条）</span>
                  <div className="cinema-controls">
                    {clips.page > 1 ? (
                      <Link className="cinema-pill-btn" href={buildGameUrl(game.slug, { q: query, sort, page: clips.page - 1 })}>
                        上一页
                      </Link>
                    ) : null}
                    {clips.page < clips.totalPages ? (
                      <Link className="cinema-pill-btn" href={buildGameUrl(game.slug, { q: query, sort, page: clips.page + 1 })}>
                        下一页
                      </Link>
                    ) : null}
                  </div>
                </nav>
              ) : null}
            </>
          ) : (
            <div className="cinema-empty">
              <strong>{query ? `没有找到匹配“${query}”的切片` : "暂时没有符合条件的切片"}</strong>
              <p>{query ? "可以清除关键词查看该游戏的全部直播切片。" : "敬请期待后续更新。"}</p>
              {query ? (
                <button type="button" className="cinema-pill-btn" onClick={handleClearSearch}>
                  查看全部切片
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
