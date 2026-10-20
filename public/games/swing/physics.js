// Position-based rope simulation, written for the cow-shed swing game.
export const limit = (value, low, high) => Math.max(low, Math.min(high, value));

export class Swing {
  constructor(width, height) { this.resize(width, height); }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.radius = limit(Math.min(width, height) * .085, 25, 43);
    this.length = limit(Math.min(width, height) * .26, 70, 155);
    this.anchor = { x: width / 2, y: height * .40 };
    this.target = { ...this.anchor };
    this.ball = { x: this.anchor.x, y: this.anchor.y + this.length };
    this.previous = { ...this.ball };
    this.angle = Math.PI / 2;
    this.speed = 0;
    this.accumulator = 0;
  }

  aim(x, y) {
    const margin = this.radius + 12;
    this.target.x = limit(x, margin, this.width - margin);
    this.target.y = limit(y, 100, this.height - Math.min(180, this.height * .35));
  }

  demonstrate(phase, revolutions) {
    // A steady demonstration orbit; seed Verlet velocity for a natural release.
    const orbit = Math.min(this.width * .025, 18);
    const radius = this.length + orbit;
    const center = { x: this.width / 2, y: this.height * .40 };
    this.anchor = { x: center.x + Math.cos(phase) * orbit, y: center.y + Math.sin(phase) * orbit };
    this.target = { ...this.anchor };
    this.ball = { x: center.x + Math.cos(phase) * radius, y: center.y + Math.sin(phase) * radius };
    const last = phase - revolutions * 2 * Math.PI / 180;
    this.previous = { x: center.x + Math.cos(last) * radius, y: center.y + Math.sin(last) * radius };
    this.angle = phase;
    this.speed = revolutions;
    this.accumulator = 0;
  }

  step(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return 0;
    seconds = Math.min(seconds, .05);
    const dt = 1 / 180;
    this.accumulator += seconds;
    let travel = 0;
    while (this.accumulator >= dt) {
      this.accumulator -= dt;
      const follow = 1 - Math.exp(-22 * dt);
      this.anchor.x += (this.target.x - this.anchor.x) * follow;
      this.anchor.y += (this.target.y - this.anchor.y) * follow;
      const drag = Math.exp(-.65 * dt);
      const x = this.ball.x;
      const y = this.ball.y;
      this.ball.x += (x - this.previous.x) * drag;
      this.ball.y += (y - this.previous.y) * drag + 1400 * dt * dt;
      this.previous.x = x;
      this.previous.y = y;
      for (let pass = 0; pass < 3; pass++) {
        const dx = this.ball.x - this.anchor.x;
        const dy = this.ball.y - this.anchor.y;
        const distance = Math.hypot(dx, dy);
        if (distance > this.length) {
          this.ball.x = this.anchor.x + dx / distance * this.length;
          this.ball.y = this.anchor.y + dy / distance * this.length;
        }
        this.ball.x = limit(this.ball.x, this.radius + 5, this.width - this.radius - 5);
        this.ball.y = limit(this.ball.y, this.radius + 5, this.height - this.radius - 5);
      }
      const angle = Math.atan2(this.ball.y - this.anchor.y, this.ball.x - this.anchor.x);
      const delta = Math.atan2(Math.sin(angle - this.angle), Math.cos(angle - this.angle));
      travel += delta;
      this.angle = angle;
    }
    this.speed += (Math.abs(travel) / (2 * Math.PI * seconds) - this.speed) * (1 - Math.exp(-8 * seconds));
    return travel;
  }
}
