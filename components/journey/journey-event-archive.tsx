"use client";

import { BookOpen } from "lucide-react";
import { ArrowUpRightIcon } from "@/components/icons";
import { JourneyVideoList } from "@/components/journey/journey-video-list";
import {
  formatCommentDate,
  useEventComments,
} from "@/components/person-comments";
import { EventRatingWidget } from "@/components/rating-widget";
import { COMMENT_MAX_LENGTH, type CommentTimeOrder } from "@/lib/comment-types";
import type { ResolvedTimelineEvent } from "@/lib/timeline-events";

type JourneyEventArchiveProps = {
  event: ResolvedTimelineEvent;
};

function JourneyArchiveDossier({ event }: { event: ResolvedTimelineEvent }) {
  const {
    order,
    changeOrder,
    comments,
    displayedComments,
    count,
    enabled,
    loading,
    loadingMore,
    unavailable,
    currentPage,
    pageCount,
    canRevealMore,
    showPagination,
    showMore,
    goToPrevPage,
    goToNextPage,
    content,
    setContent,
    submitting,
    message,
    submit,
  } = useEventComments(event.id);

  return (
    <div className="journey-archive-dossier">
      {/* 上半区：约 50:50 双栏（左：这次行程的影像 / 右：行程留言簿），各自独立滚动 */}
      <div className="journey-archive-columns">
        <JourneyVideoList eventId={event.id} videos={event.videos} manualOrder={event.videoOrder === "manual"} />

        <div className="journey-archive-col-divider" aria-hidden="true" />

        <section
          className="journey-archive-col journey-guestbook"
          aria-labelledby={`journey-guestbook-${event.id}`}
          aria-busy={loading || submitting}
        >
          <header className="journey-col-head">
            <h3 id={`journey-guestbook-${event.id}`} className="journey-archive-title-brush">
              <BookOpen size={16} strokeWidth={2.1} aria-hidden="true" />
              <span>行程留言簿</span>
            </h3>

            <div className="journey-guestbook-tools">
              <span className="journey-col-meta">
                {enabled ? `${count} 条` : unavailable ? "暂不可用" : ""}
              </span>
              {!unavailable ? (
                <label className="journey-sort-wrap">
                  <span className="sr-only">留言排序</span>
                  <select
                    className="journey-sort-select"
                    value={order}
                    disabled={loading || loadingMore}
                    aria-label="留言排序方式"
                    onChange={(e) => changeOrder(e.target.value as CommentTimeOrder)}
                  >
                    <option value="desc">最新在前</option>
                    <option value="asc">最早在前</option>
                  </select>
                </label>
              ) : null}
            </div>
          </header>

          <div className="journey-col-scroll">
            {loading ? (
              <p className="journey-col-status">正在翻开留言簿…</p>
            ) : unavailable ? (
              <div className="journey-col-empty is-unavailable">
                <p>留言服务暂时不可用</p>
                <small>待服务恢复连接后即可查看与发表本次行程的留言。</small>
              </div>
            ) : comments.length ? (
              <>
                <ol className="journey-guestbook-list">
                  {displayedComments.map((comment) => (
                    <li key={comment.id} className="journey-guestbook-item">
                      <p className="journey-guestbook-body">{comment.content}</p>
                      <time
                        className="journey-guestbook-time"
                        dateTime={comment.createdAt}
                      >
                        {formatCommentDate(comment.createdAt)}
                      </time>
                    </li>
                  ))}
                </ol>

                {canRevealMore ? (
                  <button
                    type="button"
                    className="journey-guestbook-more"
                    onClick={showMore}
                  >
                    查看更多留言
                  </button>
                ) : null}

                {showPagination ? (
                  <nav
                    className="journey-guestbook-pagination"
                    aria-label={`${event.title}的行程留言分页`}
                  >
                    <button
                      type="button"
                      disabled={currentPage === 0 || loadingMore}
                      onClick={goToPrevPage}
                    >
                      上一页
                    </button>
                    <span aria-live="polite">
                      {currentPage + 1} / {pageCount}
                    </span>
                    <button
                      type="button"
                      disabled={currentPage + 1 >= pageCount || loadingMore}
                      onClick={() => void goToNextPage()}
                    >
                      {loadingMore ? "加载中…" : "下一页"}
                    </button>
                  </nav>
                ) : null}
              </>
            ) : (
              <div className="journey-col-empty">
                <p>还没有人写下留言</p>
                <small>在下方留下你对这次行程的第一句回忆吧（审核后展示）。</small>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* 可选资料来源（仅真实存在时展示） */}
      {event.sources.length ? (
        <div className="journey-archive-sources">
          <strong>资料来源</strong>
          <div className="journey-archive-sources-list">
            {event.sources.map((source, index) =>
              source.url ? (
                <a
                  key={`${source.label}-${index}`}
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>{source.label}</span>
                  <ArrowUpRightIcon />
                </a>
              ) : (
                <span key={`${source.label}-${index}`}>{source.label}</span>
              ),
            )}
          </div>
        </div>
      ) : null}

      {/* 下方固定区 1：横跨整个档案的行程评分（暖金色描边/填充星星） */}
      <div className="journey-archive-rating">
        <EventRatingWidget
          key={`rating-${event.id}`}
          eventId={event.id}
          eventTitle={event.title}
          starVariant="outline"
        />
      </div>

      {/* 下方固定区 2：横跨整个档案底部的留言输入与提交区（始终可见） */}
      <div className="journey-archive-composer">
        <form
          className="journey-composer-form"
          onSubmit={(e) => {
            if (unavailable) {
              e.preventDefault();
              return;
            }
            void submit(e);
          }}
        >
          <label className="sr-only" htmlFor={`journey-comment-${event.id}`}>
            留下你对这次行程的回忆
          </label>
          <div className="journey-composer-input-wrap">
            <input
              id={`journey-comment-${event.id}`}
              type="text"
              className="journey-composer-input"
              maxLength={COMMENT_MAX_LENGTH}
              value={unavailable ? "" : content}
              placeholder={
                unavailable
                  ? "留言服务暂时不可用，恢复后可在此写下回忆"
                  : "留下你对这次行程的回忆……"
              }
              onChange={(e) => setContent(e.target.value)}
              disabled={submitting || unavailable}
              readOnly={unavailable}
            />
            <span className="journey-composer-count" aria-live="off">
              {unavailable ? 0 : content.length}/{COMMENT_MAX_LENGTH}
            </span>
          </div>
          <button
            type="submit"
            className="journey-composer-submit"
            disabled={submitting || unavailable || content.trim().length < 2}
          >
            {submitting ? "提交中…" : "提交留言"}
          </button>
        </form>
        {message ? (
          <p className="journey-composer-feedback" role="status">
            {message}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function JourneyEventArchive({ event }: JourneyEventArchiveProps) {
  return (
    <aside
      className="journey-archive"
      aria-label={`${event.title}事件详情档案`}
    >
      {/* 保留现有奶油色纸质档案容器与主页旅行记录簿九宫格边框 */}
      <div className="journey-archive-paper">
        <JourneyArchiveDossier key={event.id} event={event} />
      </div>
    </aside>
  );
}
