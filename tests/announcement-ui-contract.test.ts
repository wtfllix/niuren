import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const prompt = readFileSync("components/announcement-prompt.tsx", "utf8");
const layout = readFileSync("app/layout.tsx", "utf8");
const account = readFileSync("components/account-controls.tsx", "utf8");
const css = readFileSync("app/globals.css", "utf8");

describe("announcement UI contract", () => {
  it("mounts globally but does not duplicate the account request or run in management workspaces", () => {
    expect(layout).toContain("<AnnouncementPrompt />");
    expect(prompt).toContain('fetch("/api/announcements/current"');
    expect(prompt).not.toContain("/api/account");
    expect(prompt).toContain('pathname.startsWith("/manage")');
    expect(prompt).toContain('pathname.startsWith("/danmu/studio")');
  });

  it("uses a mandatory native dialog with explicit acknowledgement", () => {
    expect(prompt).toContain("<dialog");
    expect(prompt).toContain("showModal()");
    expect(prompt).toContain("onCancel={(event) => event.preventDefault()}");
    expect(prompt).not.toContain("onMouseDown");
    expect(prompt).toContain("我知道了");
    expect(prompt).toContain("正在确认…");
    expect(prompt).toContain("disabled={confirming}");
    expect(prompt).toContain("/acknowledge`");
    expect(prompt).toContain("确认失败，请稍后重试。");
  });

  it("preserves the existing unauthenticated login prompt and post-login lifecycle", () => {
    expect(account).toContain('const HOME_LOGIN_PROMPT_DISMISSED = "niuren-home-login-prompt-dismissed"');
    expect(account).toContain("state.enabled && !state.user");
    expect(account).toContain("window.location.assign");
    expect(account).toContain("data.pending?.length");
    expect(account).toContain("欢迎加入牛棚");
    expect(prompt).not.toContain("AccountLoginDialog");
  });

  it("keeps the dialog and action visible on narrow mobile viewports", () => {
    expect(css).toMatch(/\.announcement-dialog\s*\{[^}]*position:\s*fixed[^}]*inset:\s*0[^}]*margin:\s*auto/);
    expect(css).toContain("width: calc(100vw - 24px)");
    expect(css).toContain("max-height: var(--announcement-max-height)");
    expect(css).toMatch(/\.announcement-dialog-content\s*\{[^}]*overflow-y:\s*auto/);
    expect(css).toMatch(/\.announcement-dialog-actions button\s*\{[^}]*min-height:\s*46px/);
    expect(css).toContain("@media (max-width: 420px)");
    expect(prompt).toContain('document.body.style.overflow = "hidden"');
    expect(prompt).toContain("document.body.style.overflow = previousOverflow");
  });

  it("renders optional images without reserving empty space and hides failed images", () => {
    expect(prompt).toContain("announcement.imageUrl && !imageFailed ?");
    expect(prompt).toContain('className="announcement-dialog-media"');
    expect(prompt).toContain("alt={announcement.imageAlt ?? \"\"}");
    expect(prompt).toContain("onError={() => setImageFailed(true)}");
    expect(css).toMatch(/\.announcement-dialog-media img\s*\{[^}]*width:\s*auto[^}]*max-width:\s*100%[^}]*height:\s*auto[^}]*max-height:\s*min\(42dvh,420px\)[^}]*object-fit:\s*contain/);
  });
});
