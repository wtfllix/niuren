import { afterEach, describe, expect, it, vi } from "vitest";
import { CompanionToastQueue, TOAST_ENTER_MS, TOAST_HOLD_MS, TOAST_EXIT_MS } from "@/components/companion/companion-toast-queue";

const cycle = TOAST_ENTER_MS + TOAST_HOLD_MS + TOAST_EXIT_MS;
afterEach(() => { vi.useRealTimers(); });
function setup() { vi.useFakeTimers(); const queue = new CompanionToastQueue(); queue.start(); return queue; }

describe("companion notification queue", () => {
  it("enters for 180ms, holds 2200ms, exits for 200ms and then disappears", () => {
    const queue = setup();
    queue.notify({ type: "success", message: "done" });
    expect(queue.getSnapshot().phase).toBe("enter");
    vi.advanceTimersByTime(TOAST_ENTER_MS);
    expect(queue.getSnapshot().phase).toBe("hold");
    vi.advanceTimersByTime(TOAST_HOLD_MS - 1);
    expect(queue.getSnapshot().phase).toBe("hold");
    vi.advanceTimersByTime(1);
    expect(queue.getSnapshot().phase).toBe("exit");
    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(queue.getSnapshot().toast).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("never stacks or interrupts the current toast and gives queued normal notices priority", () => {
    const queue = setup();
    queue.notify({ type: "success", message: "current", priority: "low" });
    queue.notify({ type: "info", message: "low", priority: "low" });
    queue.notify({ type: "warning", message: "warning" });
    queue.notify({ type: "error", message: "error" });
    expect(queue.getSnapshot().toast?.message).toBe("current");
    for (const message of ["warning", "error", "low"]) {
      vi.advanceTimersByTime(cycle);
      expect(queue.getSnapshot().toast?.message).toBe(message);
      expect(queue.getSnapshot().phase).toBe("enter");
      expect(vi.getTimerCount()).toBe(1);
    }
    vi.advanceTimersByTime(cycle);
    expect(queue.getSnapshot().toast).toBeNull();
  });
  it("deduplicates a key while visible or pending", () => {
    const queue = setup();
    queue.notify({ type: "success", message: "one", key: "one" });
    queue.notify({ type: "success", message: "duplicate one", key: "one" });
    queue.notify({ type: "info", message: "two", key: "two" });
    queue.notify({ type: "info", message: "duplicate two", key: "two" });
    vi.advanceTimersByTime(cycle);
    expect(queue.getSnapshot().toast?.message).toBe("two");
    vi.advanceTimersByTime(cycle);
    expect(queue.getSnapshot().toast).toBeNull();
  });
  it("clears active and pending notifications on account change/unmount", () => {
    const queue = setup();
    queue.notify({ type: "success", message: "old account" });
    queue.notify({ type: "error", message: "queued" });
    queue.dispose();
    queue.notify({ type: "info", message: "late callback" });
    vi.runAllTimers();
    expect(queue.getSnapshot().toast).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    queue.start();
    queue.notify({ type: "info", message: "new account" });
    expect(queue.getSnapshot().toast?.message).toBe("new account");
  });
});
