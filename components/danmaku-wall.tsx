"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createDanmakuFeedItems } from "@/lib/comment-feed";
import type { PublicCommentFeedResponse } from "@/lib/comment-types";

type DanmakuWallProps = {
  title: string;
  status: string;
  emptyText: string;
  footerLeft: string;
  footerRight: string;
  messages: string[];
};

const tones = ["light", "mint", "gold", "coral"] as const;
const danmakuPasses = 2;

export function DanmakuWall({
  title,
  status,
  emptyText,
  footerLeft,
  footerRight,
  messages,
}: DanmakuWallProps) {
  const [comments, setComments] = useState<PublicCommentFeedResponse["comments"]>([]);
  const displayItems = useMemo(
    () => createDanmakuFeedItems(messages, comments),
    [comments, messages],
  );
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/comments", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as PublicCommentFeedResponse;
        if (response.ok && result.enabled) setComments(result.comments);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
      });
    return () => controller.abort();
  }, []);

  const activeItems = Array.from(
    { length: danmakuPasses },
    (_, pass) => displayItems.map((item, index) => ({ item, index, pass })),
  ).flat().filter(({ item, pass }) => (
    pass === 0 || (item.kind === "static" && displayItems.length <= 16)
  ));

  return (
    <section className="danmaku-wall" aria-label={title || "弹幕墙"}>
      <header className="danmaku-header">
        <span className="live-dot" aria-hidden="true" />
        {title ? <strong>{title}</strong> : null}
        <small>{status}</small>
      </header>
      <div className="danmaku-screen">
        {displayItems.length ? (
          <>
            <div className="danmaku-tracks">
              {activeItems.map(({ item, pass }, streamIndex) => {
                const duration = 12;
                const style = {
                  "--top": `${5 + (streamIndex % 8) * 11.5}%`,
                  "--duration": `${duration}s`,
                  "--delay": `-${((streamIndex / activeItems.length) * duration).toFixed(2)}s`,
                } as CSSProperties;

                return item.kind === "comment" ? (
                  <Link
                    key={`${item.id}-${pass}`}
                    href={`/people/${item.personSlug}`}
                    className="danmaku-message is-interactive"
                    style={style}
                    aria-label={`${item.text}，查看${item.personName}的页面`}
                  >
                    <small>留言</small>
                    <span>{item.text}</span>
                    <b aria-hidden="true">↗</b>
                  </Link>
                ) : (
                  <span
                    key={`${item.id}-${pass}`}
                    className={`danmaku-message is-static tone-${tones[streamIndex % tones.length]}`}
                    style={style}
                    aria-hidden="true"
                  >
                    {item.text}
                  </span>
                );
              })}
            </div>
            <ul className="sr-only">
              {displayItems.filter((item) => item.kind === "static").map((item) => (
                <li key={`${item.id}-accessible`}>{item.text}</li>
              ))}
            </ul>
          </>
        ) : <p className="danmaku-empty">{emptyText}</p>}
      </div>
      <footer className="danmaku-footer">
        {comments.length ? <span className="danmaku-interaction-hint"><b>↗</b> 亮色留言可点击</span> : footerLeft ? <span>{footerLeft}</span> : null}
        <i aria-hidden="true" />
        <span>{footerRight}</span>
      </footer>
    </section>
  );
}
