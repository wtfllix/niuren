import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const component = readFileSync(new URL("../components/streamer-console.tsx", import.meta.url), "utf8");
const shell = readFileSync(new URL("../components/site-shell.tsx", import.meta.url), "utf8");
const navigation = readFileSync(new URL("../components/site-navigation.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

describe("studio mobile UI contract", () => {
  it("removes public navigation and omits site chrome in studio mode", () => {
    expect(navigation).not.toContain('href: "/danmu/studio"');
    expect(shell).toContain('pathname.startsWith("/danmu/studio")');
    expect(shell).toContain("const toolMode = studioMode || companionMode");
    expect(shell).toMatch(/toolMode \? null : <div[^>]*data-niu-home=\{homeBrandScope\}[^>]*>\{header\}<\/div>/);
    expect(shell).toMatch(/toolMode \? null : <div[^>]*data-niu-home=\{homeBrandScope\}[^>]*>\{music\}<\/div>/);
    expect(shell).toMatch(/toolMode \? null : <div[^>]*data-niu-home=\{homeBrandScope\}[^>]*>\{footer\}<\/div>/);
  });

  it("submits the Studio login form with same-origin fetch without putting the password in a URL", () => {
    const form = readFileSync(new URL("../app/danmu/studio/login/studio-login-form.tsx", import.meta.url), "utf8");
    expect(form).toContain('action="/api/v1/danmu/studio/login"');
    expect(form).toContain('method="post"');
    expect(form).toContain("new FormData(event.currentTarget)");
    expect(form).toContain('credentials: "same-origin"');
    expect(form).toContain('Accept: "application/json"');
    expect(form).toContain("response.json()");
    expect(form).toContain("setSubmitting(false)");
    expect(form).toContain('type="password"');
  });

  it("uses one page scroll container and 44px primary controls", () => {
    expect(css).toMatch(/\.studio-controls button[^}]*width:\s*44px[^}]*height:\s*44px/);
    expect(css).toMatch(/\.studio-feed\s*\{[^}]*display:\s*block/);
    expect(css).not.toMatch(/\.studio-feed\s*\{[^}]*overflow-y/);
    expect(css).toMatch(/\.studio-feed-row\s*>\s*p\s*\{[^}]*font-size:\s*17px/);
  });

  it("keeps the mobile topbar at 58px with a two-line status", () => {
    expect(css).toMatch(/\.studio-v2\s*\{[^}]*--studio-topbar-height:\s*58px/);
    expect(css).toMatch(/\.studio-topbar\s*\{[^}]*min-height:\s*var\(--studio-topbar-height\)/);
    expect(css).toMatch(/\.studio-connection div\s*\{[^}]*display:\s*grid/);
    expect(css).toMatch(/\.studio-status-desktop\s*\{[^}]*display:\s*none/);
    expect(component).toContain('<strong className="studio-status-mobile">{connectionLabels[state.connection]}</strong>');
    expect(component).toContain('<small>{relativeTime(state.lastBusinessEventAt, now)}</small>');
  });

  it("keeps the priority area compact and scrolls only inside the drawer", () => {
    const priorityRule = css.match(/\.studio-priority-area\s*\{([^}]*)\}/)?.[1] ?? "";
    const drawerRule = css.match(/\.studio-drawer\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(priorityRule).toContain("max-height: 40svh");
    expect(priorityRule).toContain("overflow: clip");
    expect(priorityRule).not.toMatch(/position:\s*(sticky|fixed|absolute)/);
    expect(priorityRule).not.toContain("overflow-y: auto");
    expect(drawerRule).toContain("overflow-y: auto");
    expect(drawerRule).toContain("max-height: min(78svh, 720px)");
    expect(drawerRule).toMatch(/right:\s*0;\s*bottom:\s*0;\s*left:\s*0/);
    expect(component).toContain('<div className="studio-drawer-body">');
    expect(css).toMatch(/\.studio-paid-card\.is-compact \.studio-paid-content\s*\{[^}]*-webkit-line-clamp:\s*3/);
    expect(component).toContain("const paidLimit = isDesktop ? 3 : 2");
    expect(component).toContain("const giftLimit = isDesktop ? 3 : 1");
    expect(component).toContain("((visibility.paid && (isDesktop || visiblePaid.length > 0)) || (visibility.gift && (isDesktop || visibleGifts.length > 0)))");
    expect(component).toContain("(visibility.paid && (isDesktop || visiblePaid.length > 0))");
    expect(component).toContain("(visibility.gift && (isDesktop || visibleGifts.length > 0))");
    expect(component).toContain("state.paidMessages.slice(0, paidLimit)");
    expect(component).toContain("state.priorityGifts.slice(0, giftLimit)");
    expect(component).toContain("state.priorityGifts[0]?.event");
    expect(component).toContain("state.paidMessages.length - paidLimit");
    expect(component).toContain("state.priorityGifts.length - giftLimit");
    expect(component).toContain('const desktopQuery = "(min-width: 1024px)"');
    expect(css).toMatch(/\.studio-atmosphere\s*\{\s*display:\s*none/);
    expect(css).toMatch(/\.studio-priority-heading\s*\{\s*display:\s*none/);
    expect(css).toMatch(/\.studio-atmosphere-heading\s*\{\s*display:\s*none/);
    expect(component).toContain('{isDesktop ? <h2 className="studio-atmosphere-heading">实时弹幕</h2> : null}');
    expect(component).toContain('{isDesktop ? <h2 className="studio-priority-heading">上头条</h2> : null}');
    expect(component).toContain('{isDesktop ? <h2 className="studio-priority-heading">大额礼物</h2> : null}');
    expect(component).not.toContain("paidExpanded");
    expect(component).toContain('type StudioDrawer = "details" | "paid" | "gift" | null');
  });

  it("uses a desktop-only two-column reading layout without nested feed scrolling", () => {
    const desktop = css.match(/@media \(min-width: 1024px\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(component).toContain('<div className={`studio-workspace-layout${!visibility.paid && !visibility.gift ? " is-feed-only" : ""}`}>');
    expect(desktop).toMatch(/\.studio-v2\s*\{[^}]*max-width:\s*1240px/);
    expect(desktop).toMatch(/\.studio-workspace-layout\s*\{[^}]*grid-template-columns:\s*340px minmax\(0,1fr\)/);
    expect(desktop).toMatch(/\.studio-priority-area\s*\{[^}]*position:\s*sticky[^}]*top:\s*calc\(var\(--studio-topbar-height\) \+ 14px\)[^}]*max-height:\s*calc\(100svh - var\(--studio-topbar-height\) - 28px\)[^}]*gap:\s*16px/);
    expect(desktop).toMatch(/\.studio-priority-group\s*\{[^}]*padding:\s*8px 12px[^}]*border:\s*1px solid[^}]*border-radius:\s*8px/);
    expect(desktop).toMatch(/\.studio-priority-group\.is-paid\s*\{[^}]*background:\s*#fffaf9[^}]*border-color:\s*#e5d3ce/);
    expect(desktop).toMatch(/\.studio-priority-group\.is-gift\s*\{[^}]*background:\s*#fffdf6[^}]*border-color:\s*#e4d9bc/);
    expect(desktop).toMatch(/\.studio-priority-group\s*\{[^}]*gap:\s*8px/);
    expect(desktop).toMatch(/\.studio-priority-heading\s*\{[^}]*display:\s*block[^}]*font-size:\s*17px[^}]*font-weight:\s*700/);
    expect(desktop).toMatch(/\.studio-priority-group\.is-paid \.studio-priority-heading\s*\{[^}]*color:\s*#9b3432/);
    expect(desktop).toMatch(/\.studio-priority-group\.is-gift \.studio-priority-heading\s*\{[^}]*color:\s*#89630b/);
    expect(desktop).toMatch(/\.studio-priority-group \.studio-paid-card\.is-compact \.studio-paid-content\s*\{[^}]*font-size:\s*17px[^}]*font-weight:\s*700/);
    expect(desktop).toMatch(/\.studio-priority-group \.studio-paid-card\.is-compact \.studio-paid-head > span\s*\{[^}]*font-size:\s*15px[^}]*font-weight:\s*650/);
    expect(desktop).toMatch(/\.studio-priority-group \.studio-paid-card\.is-compact \.studio-paid-foot\s*\{[^}]*font-size:\s*13px/);
    expect(desktop).toMatch(/\.studio-priority-group \.studio-gift-card p\s*\{[^}]*font-size:\s*16px[^}]*font-weight:\s*700/);
    expect(desktop).toMatch(/\.studio-priority-group \.studio-gift-card > b\s*\{[^}]*font-size:\s*15px[^}]*font-weight:\s*650/);
    expect(desktop).toMatch(/\.studio-feed\s*\{[^}]*grid-column:\s*2[^}]*padding-top:\s*clamp\(0px,calc\(12vh - 84px\),46px\)/);
    expect(desktop).toMatch(/\.studio-atmosphere\s*\{[^}]*display:\s*block[^}]*height:\s*60px[^}]*margin:\s*0 auto 24px/);
    expect(desktop).toMatch(/\.studio-atmosphere-heading\s*\{[^}]*display:\s*block[^}]*font-size:\s*19px[^}]*font-weight:\s*700/);
    expect(desktop).toMatch(/\.studio-atmosphere-heading\s*\{[^}]*color:\s*#245438/);
    expect(component).toContain('<div className="studio-atmosphere">');
    expect(component).toContain('<h2 className="studio-atmosphere-heading">实时弹幕</h2>');
    expect(component).toContain('className="studio-priority-group is-paid"');
    expect(component).toContain('className="studio-priority-group is-gift"');
    expect(component).toContain('isDesktop || visiblePaid.length > 0');
    expect(component).toContain('isDesktop || visibleGifts.length > 0');
    expect(desktop).toMatch(/\.studio-feed-row\s*\{[^}]*max-width:\s*800px/);
    expect(desktop).toMatch(/\.studio-drawer\s*\{[^}]*top:\s*50%[^}]*left:\s*50%[^}]*width:\s*min\(680px,calc\(100vw - 64px\)\)[^}]*max-height:\s*min\(78svh,760px\)[^}]*overflow:\s*hidden[^}]*transform:\s*translate\(-50%,-50%\)/);
    expect(desktop).toMatch(/\.studio-drawer header\s*\{[^}]*flex:\s*none/);
    expect(desktop).toMatch(/\.studio-drawer-body\s*\{[^}]*overflow-y:\s*auto/);
    expect(desktop).not.toMatch(/\.studio-(?:feed|priority-area)\s*\{[^}]*overflow-y:\s*auto/);
  });

  it("uses a 46px single-line desktop topbar with 36px controls", () => {
    const desktop = css.match(/@media \(min-width: 1024px\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(desktop).toMatch(/\.studio-v2\s*\{[^}]*--studio-topbar-height:\s*46px/);
    expect(desktop).toMatch(/\.studio-topbar\s*\{[^}]*height:\s*var\(--studio-topbar-height\)[^}]*padding:\s*0 18px/);
    expect(desktop).toMatch(/\.studio-connection div\s*\{[^}]*display:\s*flex/);
    expect(desktop).toMatch(/\.studio-status-mobile\s*\{[^}]*display:\s*none/);
    expect(desktop).toMatch(/\.studio-controls button\s*\{[^}]*width:\s*36px[^}]*height:\s*36px/);
    expect(desktop).toMatch(/\.studio-connection:not\(\.is-open\) small, \.studio-connection\.is-paused small\s*\{[^}]*display:\s*none/);
    expect(component).toContain('state.connection === "open" && state.paused');
    expect(component).toContain('desktopPaused ? "暂停" : connectionLabels[state.connection]');
    expect(component).toContain('aria-label={state.paused ? "恢复实时展示" : "暂停实时展示"}');
    expect(component).toContain('title="保持屏幕常亮"');
    expect(component).toContain('title={isFullscreen ? "退出全屏" : "全屏"}');
    expect(component).toContain('aria-label="打开工作台详情"');
    expect(css).toContain("min-height: calc(100svh - var(--studio-topbar-height))");
    expect(css).toContain("top: calc(var(--studio-topbar-height) + 6px)");
  });

  it("feature-detects wake lock and fullscreen on the studio root", () => {
    expect(component).toContain("(navigator as WakeLockNavigator).wakeLock");
    expect(component).toContain('wakeLock.request("screen")');
    expect(component).toContain("rootRef.current?.requestFullscreen");
    expect(component).toContain("rootRef.current.requestFullscreen()");
    expect(component).not.toContain("document.documentElement.requestFullscreen");
  });

  it("reopens a terminally closed EventSource with one guarded retry timer", () => {
    expect(component).toContain("source.readyState === EventSource.CLOSED && retryTimer === null");
    expect(component).toContain("setRetryKey((value) => value + 1)");
    expect(component).toContain("window.clearTimeout(retryTimer)");
  });
});
