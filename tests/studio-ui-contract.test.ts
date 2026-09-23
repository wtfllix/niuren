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
