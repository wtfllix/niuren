import type { CSSProperties } from "react";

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
  const activeMessages = Array.from(
    { length: danmakuPasses },
    (_, pass) => messages.map((message, index) => ({ message, index, pass })),
  ).flat();

  return (
    <section className="danmaku-wall" aria-label={title || "弹幕墙"}>
      <header className="danmaku-header">
        <span className="live-dot" aria-hidden="true" />
        {title ? <strong>{title}</strong> : null}
        <small>{status}</small>
      </header>
      <div className="danmaku-screen">
        {messages.length ? (
          <>
            <div className="danmaku-tracks" aria-hidden="true">
              {activeMessages.map(({ message, index, pass }) => {
                const streamIndex = index + pass * messages.length;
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
              {messages.map((message, index) => <li key={`${message}-accessible-${index}`}>{message}</li>)}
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
