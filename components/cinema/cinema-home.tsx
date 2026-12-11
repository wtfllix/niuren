"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Film, Search, X } from "lucide-react";
import type {
  CinemaClipSort,
  CinemaGameSort,
  CinemaPagedResult,
  CinemaPublicClip,
  CinemaPublicGame,
} from "@/lib/cinema/types";
import { CinemaClipCard } from "./cinema-clip-card";
import { CinemaGameCard } from "./cinema-game-card";
import { CinemaSubmissionComposer } from "./cinema-submission-composer";

type CinemaHomeProps = {
  query: string;
  viewAllClips: boolean;
  gameSort: CinemaGameSort;
  clipSort: CinemaClipSort;
  games: CinemaPublicGame[];
  recentClips: CinemaPublicClip[];
  pagedClips: CinemaPagedResult<CinemaPublicClip> | null;
  dbUnavailable?: boolean;
};

function buildHomeUrl(params: {
  q?: string;
  view?: "clips" | null;
  gameSort?: CinemaGameSort;
  clipSort?: CinemaClipSort;
  page?: number;
}) {
  const sp = new URLSearchParams();
  if (params.q && params.q.trim()) sp.set("q", params.q.trim());
  if (params.view === "clips") sp.set("view", "clips");
  if (params.gameSort && params.gameSort !== "default") sp.set("gameSort", params.gameSort);
  if (params.clipSort && params.clipSort !== "latest") sp.set("sort", params.clipSort);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return qs ? `/cinema?${qs}` : "/cinema";
}

export function CinemaHome({
  query,
  viewAllClips,
  gameSort,
  clipSort,
  games,
  recentClips,
  pagedClips,
  dbUnavailable = false,
}: CinemaHomeProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(query);
  const isSearching = Boolean(query.trim());

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = searchInput.trim();
    router.push(
      buildHomeUrl({
        q: trimmed,
        view: viewAllClips && !trimmed ? "clips" : null,
        gameSort,
        clipSort,
        page: 1,
      }),
    );
  }

  function handleClearSearch() {
    setSearchInput("");
    router.push(buildHomeUrl({ gameSort }));
  }

  return (
    <div className="shell page-shell cinema-page">
      <header className="cinema-hero">
        <div className="cinema-hero-main">
          <span className="cinema-hero-kicker">
            <Film size={16} strokeWidth={2} aria-hidden="true" />
            <span>Niu Cinema</span>
          </span>
          <h1>牛棚放映厅</h1>
          <p className="cinema-hero-sub">那些一起看过的游戏直播，都值得被好好收藏。</p>
        </div>

        <div className="cinema-hero-tools">
          <form className="cinema-search-bar" role="search" onSubmit={handleSearchSubmit}>
            <Search className="cinema-search-icon" size={17} aria-hidden="true" />
            <input
              type="search"
              aria-label="寻找游戏或直播切片"
              placeholder="寻找游戏或直播切片……"
              value={searchInput}
              maxLength={100}
              onChange={(event) => setSearchInput(event.target.value)}
            />
            {searchInput || isSearching ? (
              <button type="button" className="cinema-search-clear" aria-label="清除搜索" onClick={handleClearSearch}>
                <X size={15} aria-hidden="true" />
              </button>
            ) : null}
            <button type="submit" className="cinema-search-submit">搜索</button>
          </form>
          <CinemaSubmissionComposer />
        </div>
      </header>

      {dbUnavailable ? (
        <div className="cinema-empty" role="status">
          <strong>放映厅档案正在整理中</strong>
          <p>当前数据库连接暂不可用，请稍后再来翻阅。</p>
        </div>
      ) : isSearching ? (
        <>
          <section className="cinema-section" aria-label="匹配的游戏">
            <div className="cinema-section-head">
              <div className="cinema-section-title">
                <h2>匹配的游戏</h2>
                <span className="cinema-section-count">共 {games.length} 个</span>
              </div>
              <button type="button" className="cinema-pill-btn" onClick={handleClearSearch}>
                返回游戏收藏馆
              </button>
            </div>
            {games.length > 0 ? (
              <div className="cinema-game-grid">
                {games.map((game) => <CinemaGameCard key={game.id} game={game} />)}
              </div>
            ) : (
              <div className="cinema-empty">
                <strong>没有找到匹配“{query}”的游戏</strong>
                <p>可以试试其他游戏简称，或看看下方的切片搜索结果。</p>
              </div>
            )}
          </section>

          <section className="cinema-section" aria-label="匹配的直播切片">
            <div className="cinema-section-head">
              <div className="cinema-section-title">
                <h2>匹配的直播切片</h2>
                <span className="cinema-section-count">共 {pagedClips?.total ?? 0} 条</span>
              </div>
              <label>
                <span className="sr-only">切片排序</span>
                <select
                  className="cinema-select"
                  value={clipSort}
                  onChange={(event) => router.push(buildHomeUrl({ q: query, clipSort: event.target.value as CinemaClipSort, page: 1 }))}
                >
                  <option value="latest">最近收录</option>
                  <option value="oldest">最早收录</option>
                  <option value="live_date">原直播日期</option>
                  <option value="source_published">原视频发布时间</option>
                </select>
              </label>
            </div>

            {pagedClips && pagedClips.items.length > 0 ? (
              <>
                <div className="cinema-clip-grid">
                  {pagedClips.items.map((clip) => (
                    <CinemaClipCard key={clip.id} clip={clip} showGameName />
                  ))}
                </div>
                {pagedClips.totalPages > 1 ? (
                  <nav className="cinema-pagination" aria-label="搜索结果分页">
                    <span>第 {pagedClips.page} / {pagedClips.totalPages} 页（共 {pagedClips.total} 条）</span>
                    <div className="cinema-controls">
                      {pagedClips.page > 1 ? (
                        <Link
                          className="cinema-pill-btn"
                          href={buildHomeUrl({ q: query, clipSort, page: pagedClips.page - 1 })}
                        >
                          上一页
                        </Link>
                      ) : null}
                      {pagedClips.page < pagedClips.totalPages ? (
                        <Link
                          className="cinema-pill-btn"
                          href={buildHomeUrl({ q: query, clipSort, page: pagedClips.page + 1 })}
                        >
                          下一页
                        </Link>
                      ) : null}
                    </div>
                  </nav>
                ) : null}
              </>
            ) : (
              <div className="cinema-empty">
                <strong>没有找到匹配“{query}”的直播切片</strong>
                <p>换个关键词或原作者名再试试看。</p>
              </div>
            )}
          </section>
        </>
      ) : viewAllClips && pagedClips ? (
        <section className="cinema-section" aria-label="全部已收录切片">
          <div className="cinema-section-head">
            <div className="cinema-section-title">
              <h2>全部直播切片</h2>
              <span className="cinema-section-count">共 {pagedClips.total} 条</span>
            </div>
            <div className="cinema-controls">
              <Link className="cinema-pill-btn" href="/cinema">返回游戏收藏馆</Link>
              <select
                aria-label="排序方式"
                className="cinema-select"
                value={clipSort}
                onChange={(event) => router.push(buildHomeUrl({ view: "clips", clipSort: event.target.value as CinemaClipSort, page: 1 }))}
              >
                <option value="latest">最近收录</option>
                <option value="oldest">最早收录</option>
                <option value="live_date">原直播日期</option>
                <option value="source_published">原视频发布时间</option>
              </select>
            </div>
          </div>

          {pagedClips.items.length > 0 ? (
            <>
              <div className="cinema-clip-grid">
                {pagedClips.items.map((clip) => (
                  <CinemaClipCard key={clip.id} clip={clip} showGameName />
                ))}
              </div>
              {pagedClips.totalPages > 1 ? (
                <nav className="cinema-pagination" aria-label="全部切片分页">
                  <span>第 {pagedClips.page} / {pagedClips.totalPages} 页（共 {pagedClips.total} 条）</span>
                  <div className="cinema-controls">
                    {pagedClips.page > 1 ? (
                      <Link className="cinema-pill-btn" href={buildHomeUrl({ view: "clips", clipSort, page: pagedClips.page - 1 })}>
                        上一页
                      </Link>
                    ) : null}
                    {pagedClips.page < pagedClips.totalPages ? (
                      <Link className="cinema-pill-btn" href={buildHomeUrl({ view: "clips", clipSort, page: pagedClips.page + 1 })}>
                        下一页
                      </Link>
                    ) : null}
                  </div>
                </nav>
              ) : null}
            </>
          ) : (
            <div className="cinema-empty">
              <strong>还没有已发布的直播切片</strong>
              <p>放映厅整理好新切片后会在这里出现。</p>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="cinema-section" aria-label="游戏收藏馆">
            <div className="cinema-section-head">
              <div className="cinema-section-title">
                <h2>游戏收藏馆</h2>
                <span className="cinema-section-count">共 {games.length} 款游戏</span>
              </div>
              <div className="cinema-controls" role="group" aria-label="游戏排序">
                <Link
                  href={buildHomeUrl({ gameSort: "default" })}
                  className={`cinema-pill-btn${gameSort === "default" ? " is-active" : ""}`}
                >
                  默认排序
                </Link>
                <Link
                  href={buildHomeUrl({ gameSort: "latest" })}
                  className={`cinema-pill-btn${gameSort === "latest" ? " is-active" : ""}`}
                >
                  最近更新
                </Link>
                <Link
                  href={buildHomeUrl({ gameSort: "count" })}
                  className={`cinema-pill-btn${gameSort === "count" ? " is-active" : ""}`}
                >
                  切片数量
                </Link>
              </div>
            </div>

            {games.length > 0 ? (
              <div className="cinema-game-grid">
                {games.map((game) => <CinemaGameCard key={game.id} game={game} />)}
              </div>
            ) : (
              <div className="cinema-empty">
                <strong>游戏收藏架还是空的</strong>
                <p>等管理员收录并发布第一批游戏直播切片后，这里就会亮起来。</p>
              </div>
            )}
          </section>

          <section className="cinema-section" aria-label="最近收录">
            <div className="cinema-section-head">
              <div className="cinema-section-title">
                <h2>最近收录</h2>
                <span className="cinema-section-count">按站内首次收录时间展示</span>
              </div>
              {recentClips.length > 0 ? (
                <Link className="cinema-pill-btn" href={buildHomeUrl({ view: "clips" })}>
                  查看全部切片 →
                </Link>
              ) : null}
            </div>

            {recentClips.length > 0 ? (
              <div className="cinema-clip-grid">
                {recentClips.map((clip) => (
                  <CinemaClipCard key={clip.id} clip={clip} showGameName />
                ))}
              </div>
            ) : (
              <div className="cinema-empty">
                <strong>暂时还没有收录切片</strong>
                <p>敬请期待后续更新。</p>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
