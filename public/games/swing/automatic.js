const MIN_SPEED = 1.2;
const MAX_SPEED = 4.6;

export class AutomaticSwing {
  constructor(random = Math.random) {
    this.random = random;
    this.reset();
  }

  reset(phase = 0) {
    this.phase = phase;
    this.speed = MIN_SPEED + this.random() * (MAX_SPEED - MIN_SPEED);
    this.targetSpeed = this.speed;
    this.remaining = 0;
  }

  step(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const dt = Math.min(seconds, .05);
    this.remaining -= dt;
    if (this.remaining <= 0) {
      const range = MAX_SPEED - MIN_SPEED;
      // Wrap a random offset so each new target is at least .7 turns/s away.
      const offset = .7 + this.random() * (range - 1.4);
      this.targetSpeed = MIN_SPEED + (this.speed - MIN_SPEED + offset) % range;
      this.remaining = 2 + this.random() * 3;
    }
    this.speed += (this.targetSpeed - this.speed) * (1 - Math.exp(-1.6 * dt));
    this.phase += dt * Math.PI * 2 * this.speed;
  }
}
