import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const component = readFileSync(new URL("../components/streamer-console.tsx", import.meta.url), "utf8");
const shell = readFileSync(new URL("../components/site-shell.tsx", import.meta.url), "utf8");
const navigation = readFileSync(new URL("../components/site-navigation.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

describe("studio mobile UI contract", () => {
  it("removes public navigation and omits site chrome in studio mode", () => {
    expect(navigation).not.toContain('href: "/danmu/studio"');
    expect(shell).toContain('usePathname().startsWith("/danmu/studio")');
    expect(shell).toContain("studioMode ? null : header");
    expect(shell).toContain("studioMode ? null : music");
    expect(shell).toContain("studioMode ? null : footer");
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

  it("keeps the priority area compact and scrolls only inside the drawer", () => {
    const priorityRule = css.match(/\.studio-priority-area\s*\{([^}]*)\}/)?.[1] ?? "";
    const drawerRule = css.match(/\.studio-drawer\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(priorityRule).toContain("max-height: 40svh");
    expect(priorityRule).toContain("overflow: clip");
    expect(priorityRule).not.toMatch(/position:\s*(sticky|fixed|absolute)/);
    expect(priorityRule).not.toContain("overflow-y: auto");
    expect(drawerRule).toContain("overflow-y: auto");
    expect(drawerRule).toContain("max-height: min(78svh, 720px)");
    expect(css).toMatch(/\.studio-paid-card\.is-compact \.studio-paid-content\s*\{[^}]*-webkit-line-clamp:\s*3/);
    expect(component).toContain("state.paidMessages.slice(0, 2)");
    expect(component).toContain("state.priorityGifts[0]?.event");
    expect(component).not.toContain("paidExpanded");
    expect(component).toContain('type StudioDrawer = "details" | "paid" | "gift" | null');
  });

  it("uses a desktop-only two-column reading layout without nested feed scrolling", () => {
    const desktop = css.match(/@media \(min-width: 1024px\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(component).toContain('<div className="studio-workspace-layout">');
    expect(desktop).toMatch(/\.studio-v2\s*\{[^}]*max-width:\s*1240px/);
    expect(desktop).toMatch(/\.studio-workspace-layout\s*\{[^}]*grid-template-columns:\s*340px minmax\(0,1fr\)/);
    expect(desktop).toMatch(/\.studio-priority-area\s*\{[^}]*position:\s*sticky[^}]*top:\s*72px[^}]*max-height:\s*70svh/);
    expect(desktop).toMatch(/\.studio-feed\s*\{[^}]*grid-column:\s*2[^}]*padding-top:\s*clamp\(120px,18vh,220px\)/);
    expect(desktop).toMatch(/\.studio-feed-row\s*\{[^}]*max-width:\s*800px/);
    expect(desktop).toMatch(/\.studio-drawer\s*\{[^}]*width:\s*min\(640px,calc\(100vw - 48px\)\)/);
    expect(desktop).not.toMatch(/\.studio-(?:feed|priority-area)\s*\{[^}]*overflow-y:\s*auto/);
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
