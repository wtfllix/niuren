export type CompanionToastType = "success" | "info" | "warning" | "error";
export type CompanionToastInput = {
  type: CompanionToastType;
  message: string;
  reward?: number;
  priority?: "normal" | "low";
  key?: string;
};
type Toast = CompanionToastInput & { id: number };
export type CompanionToastSnapshot = { toast: Toast | null; phase: "enter" | "hold" | "exit" };
export const EMPTY_TOAST: CompanionToastSnapshot = { toast: null, phase: "hold" };
export const TOAST_ENTER_MS = 180;
export const TOAST_HOLD_MS = 2200;
export const TOAST_EXIT_MS = 200;

/** One notification and one timer at a time, scoped to this companion account. */
export class CompanionToastQueue {
  private snapshot = EMPTY_TOAST;
  private waiting: Toast[] = [];
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sequence = 0;
  private active = false;

  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  start = () => { this.active = true; };
  dispose = () => {
    this.active = false;
    clearTimeout(this.timer);
    this.waiting = [];
    this.publish(EMPTY_TOAST);
  };
  notify = (input: CompanionToastInput) => {
    if (!this.active) return;
    if (input.key && (this.snapshot.toast?.key === input.key || this.waiting.some(item => item.key === input.key))) return;
    const toast = { ...input, id: ++this.sequence };
    if (!this.snapshot.toast) { this.show(toast); return; }
    const lowIndex = this.waiting.findIndex(item => item.priority === "low");
    if (input.priority !== "low" && lowIndex >= 0) this.waiting.splice(lowIndex, 0, toast);
    else this.waiting.push(toast);
  };
  private publish(snapshot: CompanionToastSnapshot) {
    this.snapshot = snapshot;
    this.listeners.forEach(listener => listener());
  }
  private show(toast: Toast) {
    this.publish({ toast, phase: "enter" });
    this.timer = setTimeout(() => {
      this.publish({ toast, phase: "hold" });
      this.timer = setTimeout(() => {
        this.publish({ toast, phase: "exit" });
        this.timer = setTimeout(() => {
          const next = this.waiting.shift();
          if (next) this.show(next);
          else this.publish(EMPTY_TOAST);
        }, TOAST_EXIT_MS);
      }, TOAST_HOLD_MS);
    }, TOAST_ENTER_MS);
  }
}
