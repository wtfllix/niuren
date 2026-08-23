"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { mergeDanmakuMessages } from "@/lib/comment-feed";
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
  const displayMessages = useMemo(
    () => mergeDanmakuMessages(messages, comments),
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

  const activeMessages = Array.from(
    { length: danmakuPasses },
    (_, pass) => displayMessages.map((message, index) => ({ message, index, pass })),
  ).flat();

  return (
    <section className="danmaku-wall" aria-label={title || "弹幕墙"}>
      <header className="danmaku-header">
        <span className="live-dot" aria-hidden="true" />
        {title ? <strong>{title}</strong> : null}
        <small>{status}</small>
      </header>
      <div className="danmaku-screen">
        {displayMessages.length ? (
          <>
            <div className="danmaku-tracks" aria-hidden="true">
              {activeMessages.map(({ message, index, pass }) => {
                const streamIndex = index + pass * displayMessages.length;
                const style = {
                  "--top": `${5 + (streamIndex % 8) * 11.5}%`,
                  "--duration": `${7.2 + (streamIndex % 5) * 0.7}s`,
                  "--delay": `-${(index * 1.45 + pass * 4.2) % 9}s`,
                } as CSSProperties;

                return (
                  <span
                    key={`${message}-${index}-${pass}`}
                    className={`danmaku-message tone-${tones[streamIndex % tones.length]}`}
                    style={style}
                  >
                    {message}
                  </span>
                );
              })}
            </div>
            <ul className="sr-only">
              {displayMessages.map((message, index) => <li key={`${message}-accessible-${index}`}>{message}</li>)}
            </ul>
          </>
        ) : <p className="danmaku-empty">{emptyText}</p>}
      </div>
      <footer className="danmaku-footer">
        {footerLeft ? <span>{footerLeft}</span> : null}
        <i aria-hidden="true" />
        <span>{footerRight}</span>
      </footer>
    </section>
  );
}
