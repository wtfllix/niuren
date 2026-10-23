import { RULES } from "../core/rules";

export type Scheduler = { request: (fn: (time: number) => void) => number; cancel: (id: number) => void };

/** One RAF owner. Restart/resume discards elapsed background time. */
export class FixedLoop {
  private handle: number | null = null;
  private previous: number | null = null;
  private accumulator = 0;
  private active = false;
  constructor(private readonly scheduler: Scheduler, private readonly step: () => void, private readonly draw: () => void, private readonly failure: (error: unknown) => void) {}
  private readonly tick = (time: number) => {
    this.handle = null;
    if (!this.active) return;
    try {
      if (this.previous !== null) this.accumulator += Math.min(100, Math.max(0, time - this.previous));
      this.previous = time;
      while (this.accumulator + 1e-7 >= RULES.stepMs && this.active) {
        this.accumulator -= RULES.stepMs;
        this.step();
      }
      this.draw();
      if (this.active) this.handle = this.scheduler.request(this.tick);
    } catch (error) { this.stop(); this.failure(error); }
  };
  start() {
    if (this.active) return;
    this.active = true;
    this.previous = null; this.accumulator = 0;
    this.handle = this.scheduler.request(this.tick);
  }
  stop() {
    this.active = false;
    if (this.handle !== null) this.scheduler.cancel(this.handle);
    this.handle = null; this.previous = null; this.accumulator = 0;
  }
}
