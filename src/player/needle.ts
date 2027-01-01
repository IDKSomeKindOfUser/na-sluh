/** The spring behind the needle and the even spacing of its angle. No DOM here. */

/** Damping 0.76 gives the 2.5 % overshoot of --spring. Velocity survives a change of target. */
export class Spring {
  x: number;
  to: number;
  v = 0;
  private readonly k: number;
  private readonly c: number;

  constructor(x: number, k: number, z = 0.76) {
    this.x = x;
    this.to = x;
    this.k = k;
    this.c = 2 * z * Math.sqrt(k);
  }

  step(dt: number): void {
    for (let left = dt; left > 0; left -= 0.004) {
      const h = Math.min(left, 0.004);
      this.v += (this.k * (this.to - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.to - this.x) < 0.0004 && Math.abs(this.v) < 0.004) this.set(this.to);
  }

  set(x: number): void {
    this.x = x;
    this.to = x;
    this.v = 0;
  }

  get still(): boolean {
    return this.x === this.to && this.v === 0;
  }
}

/** An even level squeezes the same arc length to either side of upright. */
export function needleAngle(p: number): number {
  return Math.asin(((p - 0.5) * 180) / 122);
}
