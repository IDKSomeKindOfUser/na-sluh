import { reducedMotion } from "../engine";

const STEP = 1 / 60;

/** One element of the logo and the transform it takes for the given parameter values. */
export interface Target {
  el: Element;
  pose: (values: readonly number[]) => string;
}

export interface ParamSpec {
  /** Settling time as in spring(): the larger, the calmer. */
  seconds: number;
  /** 1 is critically damped, below 1 lets the spring overshoot. */
  damping?: number;
  rest?: number;
}

export interface Change {
  goal?: number;
  seconds?: number;
  damping?: number;
  /** Adds speed at once, for a small bounce or squash. */
  kick?: number;
}

export interface Watch {
  param: number;
  direction: "up" | "down";
  level: number;
  run: () => void;
}

interface Path {
  from: number;
  velocity: number;
  goal: number;
  omega: number;
  damping: number;
  rest: number;
}

/** Exact damped spring at time `t`, returning value and speed. */
function at(path: Path, t: number): [number, number] {
  const gap = path.from - path.goal;
  const decay = Math.exp(-path.omega * path.damping * t);
  if (path.damping >= 0.999) {
    const pull = path.velocity + path.omega * gap;
    return [path.goal + (gap + pull * t) * decay, (path.velocity - path.omega * pull * t) * decay];
  }
  const a = path.damping * path.omega;
  const b = path.omega * Math.sqrt(1 - path.damping * path.damping);
  const cos = Math.cos(b * t);
  const sin = Math.sin(b * t) / b;
  return [
    path.goal + decay * (gap * cos + (path.velocity + a * gap) * sin),
    decay * (path.velocity * cos - (a * path.velocity + path.omega * path.omega * gap) * sin),
  ];
}

function calm(path: Path, t: number): boolean {
  const [value, velocity] = at(path, t);
  if (path.damping >= 0.999) {
    return Math.abs(value - path.goal) < 0.0006 && Math.abs(velocity) < 0.006;
  }
  return Math.abs(value - path.goal) + Math.abs(velocity / path.omega) < 0.0004;
}

function crossing(times: readonly number[], values: readonly number[][], watch: Watch): number {
  const level = watch.level;
  const first = values[0]?.[watch.param] ?? 0;
  if (watch.direction === "up" ? first >= level : first <= level) return 0;
  for (let i = 1; i < values.length; i += 1) {
    const value = values[i]?.[watch.param] ?? first;
    if (watch.direction === "up" ? value >= level : value <= level) return times[i] ?? 0;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * Several springs that paint through one baked WAAPI animation per element. Every change of goal
 * starts from the pose and speed the browser is painting right now, so a gesture can be
 * interrupted at any moment without a jump. Nothing is written per frame.
 */
export class LogoActor {
  private paths: Path[];
  private resolve: () => Target[];
  private onRest: (() => void) | undefined;
  private animations: Animation[] = [];
  private clock: Animation | null = null;
  private duration = 0;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(specs: readonly ParamSpec[], resolve: () => Target[], onRest?: () => void) {
    this.resolve = resolve;
    this.onRest = onRest;
    this.paths = specs.map((spec) => {
      const rest = spec.rest ?? 0;
      return {
        from: rest,
        velocity: 0,
        goal: rest,
        omega: 6.35 / spec.seconds,
        damping: spec.damping ?? 0.76,
        rest,
      };
    });
  }

  /** Values and speeds at the moment being painted. */
  private now(): { values: number[]; velocities: number[] } {
    const values: number[] = [];
    const velocities: number[] = [];
    if (this.clock === null) {
      for (const path of this.paths) {
        values.push(path.from);
        velocities.push(0);
      }
      return { values, velocities };
    }
    const raw = this.clock.currentTime;
    const time = typeof raw === "number" ? Math.min(Math.max(raw / 1000, 0), this.duration) : 0;
    for (const path of this.paths) {
      if (time >= this.duration) {
        values.push(path.goal);
        velocities.push(0);
      } else {
        const [value, velocity] = at(path, time);
        values.push(value);
        velocities.push(velocity);
      }
    }
    return { values, velocities };
  }

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private cancelAnimations(): void {
    for (const animation of this.animations) animation.cancel();
    this.animations = [];
    this.clock = null;
  }

  private rest(): void {
    for (const path of this.paths) {
      path.from = path.goal;
      path.velocity = 0;
    }
    this.onRest?.();
  }

  to(changes: Readonly<Record<number, Change>>, watch?: Watch): void {
    if (reducedMotion()) return;
    const current = this.now();
    let changed = false;
    const next = this.paths.map((path, index) => {
      const change = changes[index];
      let goal = path.goal;
      let omega = path.omega;
      let damping = path.damping;
      let velocity = current.velocities[index] ?? 0;
      if (change !== undefined) {
        if (change.goal !== undefined && change.goal !== goal) {
          goal = change.goal;
          changed = true;
        }
        if (change.seconds !== undefined) {
          const value = 6.35 / change.seconds;
          if (Math.abs(value - omega) > 1e-6) {
            omega = value;
            changed = true;
          }
        }
        if (change.damping !== undefined && Math.abs(change.damping - damping) > 1e-6) {
          damping = change.damping;
          changed = true;
        }
        if (change.kick !== undefined && change.kick !== 0) {
          velocity += change.kick;
          changed = true;
        }
      }
      return {
        from: current.values[index] ?? 0,
        velocity,
        goal,
        omega,
        damping,
        rest: path.rest,
      };
    });
    if (!changed) return;

    this.clearTimer();
    this.cancelAnimations();
    this.paths = next;

    const moving = next.map(
      (path) => Math.abs(path.from - path.goal) > 1e-9 || Math.abs(path.velocity) > 1e-9,
    );
    if (!moving.some(Boolean)) {
      for (const path of next) {
        path.from = path.goal;
        path.velocity = 0;
      }
    }

    const times = [0];
    const values = [next.map((path) => path.from)];
    let time = 0;
    for (;;) {
      time += STEP;
      if (next.every((path, index) => !moving[index] || calm(path, time))) break;
      times.push(time);
      values.push(next.map((path) => at(path, time)[0]));
      // A safety stop far beyond any visible motion.
      if (time > 15) break;
    }
    times.push(time);
    values.push(next.map((path) => path.goal));
    this.duration = time;

    const generation = ++this.generation;
    const duration = Math.max(1, time * 1000);
    const animations: Animation[] = [];
    for (const target of this.resolve()) {
      const frames = values.map((sample) => ({ transform: target.pose(sample) }));
      animations.push(target.el.animate(frames, { duration, easing: "linear", fill: "both" }));
    }
    this.animations = animations;
    const clock = animations[0] ?? null;
    this.clock = clock;
    if (clock === null) {
      if (next.every((path) => path.goal === path.rest)) this.rest();
      return;
    }

    clock.onfinish = () => {
      if (generation !== this.generation) return;
      this.clock = null;
      for (const path of this.paths) {
        path.from = path.goal;
        path.velocity = 0;
      }
      if (this.paths.every((path) => path.goal === path.rest)) {
        this.cancelAnimations();
        this.rest();
      }
    };

    if (watch !== undefined) {
      const delay = crossing(times, values, watch);
      if (Number.isFinite(delay)) {
        this.timer = setTimeout(
          () => {
            this.timer = undefined;
            if (generation !== this.generation) return;
            watch.run();
          },
          Math.max(0, delay * 1000),
        );
      }
    }
  }
}
