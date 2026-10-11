"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { CompanionProfile } from "./companion-profile";
import { CompanionDanmuSection } from "./companion-danmu-section";
import { CompanionLoginGate } from "./companion-login-gate";
import { useCompanionSession, useCompanionTop } from "./use-companion";
import { companionCowCopy, companionMood } from "./companion-presentation";

const windows = [
  { key: "1m", label: "1 分钟" },
  { key: "5m", label: "5 分钟" },
  { key: "10m", label: "10 分钟" },
] as const;

export function CompanionExperience() {
  const session = useCompanionSession();
  return <div className="companion-experience">
    <header className="companion-header">
      <div className="companion-brand"><span aria-hidden="true">🐮</span><h1>三千牛棚 <span>·</span> 直播伴侣</h1></div>
    </header>
    {session.view.loading || !session.view.user
      ? <CompanionLoginGate view={session.view} retry={session.retry} />
      : <CompanionWorkspace {...session} />}
  </div>;
}

function CompanionWorkspace({ view, now, retry }: ReturnType<typeof useCompanionSession>) {
  const top = useCompanionTop();
  const [activeWindow, setActiveWindow] = useState<(typeof windows)[number]["key"]>("1m");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "ArrowRight" ? (index + 1) % windows.length
      : event.key === "ArrowLeft" ? (index + windows.length - 1) % windows.length
      : event.key === "Home" ? 0 : event.key === "End" ? windows.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    setActiveWindow(windows[next].key);
    tabRefs.current[next]?.focus();
  }
  const mood = companionMood(view, now);
  const cow = companionCowCopy[mood];
  return <div className="companion-content">
    <CompanionProfile view={view} now={now} retry={retry} mood={mood} />
    <div className="companion-board-intro"><span>热门弹幕</span><small>{top.interrupted ? "更新暂时中断" : "点击可复制"}</small></div>
    <div className="companion-rankings">
      <div className="companion-tabs" role="tablist" aria-label="热门弹幕时间窗口">
        {windows.map((window, index) => <button key={window.key} type="button" role="tab" id={`companion-tab-${window.key}`}
          aria-controls={`companion-panel-${window.key}`} aria-selected={activeWindow === window.key} tabIndex={activeWindow === window.key ? 0 : -1}
          ref={(element) => { tabRefs.current[index] = element; }} onKeyDown={(event) => navigateTabs(event, index)}
          onClick={() => setActiveWindow(window.key)}>{window.label}</button>)}
      </div>
      {windows.map((window) => <CompanionDanmuSection key={window.key} windowName={window.key}
        active={activeWindow === window.key} items={top.data?.windows.find((item) => item.window === window.key)?.items} loading={top.loading} />)}
    </div>
    <section className="companion-cow" aria-label="牛崽陪伴区域">
      <span className="companion-cow-face" aria-hidden="true">🐮</span>
      <p>{cow.title}</p>
      <small>{cow.detail}</small>
    </section>
    <p className="companion-footnote">弹幕来自直播间 · 陪伴由你我慢慢积累</p>
  </div>;
}
