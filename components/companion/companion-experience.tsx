"use client";

import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { CompanionProfile } from "./companion-profile";
import { CompanionDanmuSection } from "./companion-danmu-section";
import { CompanionLoginGate } from "./companion-login-gate";
import { useCompanionSession, useCompanionTop } from "./use-companion";
import { companionMood } from "./companion-presentation";
import { CompanionCow } from "./companion-cow";
import { useCowCompanion } from "./use-cow-companion";
import { CompanionAutoCheckin } from "./companion-auto-checkin";
import { CompanionToastProvider } from "./companion-toast";

const windows = [
  { key: "1m", label: "1 分钟" },
  { key: "5m", label: "5 分钟" },
  { key: "10m", label: "10 分钟" },
] as const;

export function CompanionExperience() {
  const session = useCompanionSession();
  return <CompanionToastProvider key={session.view.user?.id ?? "guest"}><div className="companion-experience">
    {session.view.loading || !session.view.user
      ? <CompanionLoginGate view={session.view} retry={session.retry} />
      : <ConnectedCompanionWorkspace {...session} />}
    {session.view.user && <CompanionAutoCheckin key={session.view.user.id} userId={session.view.user.id} />}
  </div></CompanionToastProvider>;
}

function ConnectedCompanionWorkspace(props: ReturnType<typeof useCompanionSession>) {
  const top = useCompanionTop();
  return <CompanionWorkspace {...props} top={top} />;
}

export function CompanionWorkspace({ view, now, retry, top }: ReturnType<typeof useCompanionSession> & { top: ReturnType<typeof useCompanionTop> }) {
  const cowCompanion = useCowCompanion(view.user?.id);
  const [activeWindow, setActiveWindow] = useState<(typeof windows)[number]["key"]>("1m");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  function markButtonInteraction(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element)) return;
    const control = event.target.closest("button, a[href]");
    if (control && event.currentTarget.contains(control) && !control.matches(":disabled, [aria-disabled='true']")) {
      cowCompanion.markInteraction();
    }
  }
  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "ArrowRight" ? (index + 1) % windows.length
      : event.key === "ArrowLeft" ? (index + windows.length - 1) % windows.length
      : event.key === "Home" ? 0 : event.key === "End" ? windows.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    cowCompanion.markInteraction();
    setActiveWindow(windows[next].key);
    tabRefs.current[next]?.focus();
  }
  const mood = companionMood(view, now);
  return <div className="companion-content" onClickCapture={markButtonInteraction}>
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
    <CompanionCow state={cowCompanion.state} />
  </div>;
}
