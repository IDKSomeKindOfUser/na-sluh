import { reducedMotion } from "./engine";

/** Moves something by `dt` seconds. Returns false when it has come to rest. */
export type Step = (dt: number) => boolean;

const steps = new Set<Step>();
let frame = 0;
let last = 0;

function draw(now: number): void {
  // After a hidden tab or a long task the motion goes on from where it was, without a jump.
  const dt = last === 0 ? 1 / 60 : Math.min((now - last) / 1000, 0.05);
  last = now;
  for (const step of [...steps]) if (steps.has(step) && !step(dt)) steps.delete(step);
  if (steps.size > 0) frame = requestAnimationFrame(draw);
  else frame = last = 0;
}

/** One frame loop for everything drawn by hand. It sleeps while nothing moves. */
export function animate(step: Step): void {
  steps.add(step);
  if (frame === 0) frame = requestAnimationFrame(draw);
}

export function halt(step: Step): void {
  steps.delete(step);
}

export interface Spring {
  readonly value: number;
  /** Heads for a new goal from the current place and speed. `kick` adds speed, units per second. */
  to(goal: number, seconds?: number, kick?: number): void;
  /** Puts it at a place at once, at rest. */
  set(value: number): void;
  stop(): void;
}

/**
 * The exact solution of a damped spring, so the frame rate does not change the motion.
 * `seconds` is about how long it takes to settle, `damping` below 1 lets it overshoot.
 * Without motion it goes to the goal at once.
 */
export function spring(
  paint: (value: number) => void,
  value = 0,
  seconds = 0.594,
  damping = 0.76,
): Spring {
  let at = value;
  let goal = value;
  let speed = 0;
  let w = 6.35 / seconds;

  const step: Step = (dt) => {
    const x = at - goal;
    const a = damping * w;
    const b = Math.sqrt(w * w - a * a);
    const cos = Math.cos(b * dt);
    const sin = Math.sin(b * dt) / b;
    const decay = Math.exp(-a * dt);
    at = goal + decay * (x * cos + (speed + a * x) * sin);
    speed = decay * (speed * cos - (a * speed + w * w * x) * sin);
    const rest = reducedMotion() || Math.abs(at - goal) + Math.abs(speed / w) < 0.0004;
    if (rest) {
      at = goal;
      speed = 0;
    }
    paint(at);
    return !rest;
  };

  return {
    get value() {
      return at;
    },
    to(next, over = seconds, kick = 0) {
      goal = next;
      w = 6.35 / over;
      if (reducedMotion()) {
        halt(step);
        step(0);
        return;
      }
      speed += kick;
      animate(step);
    },
    set(next) {
      halt(step);
      at = goal = next;
      speed = 0;
      paint(at);
    },
    stop() {
      halt(step);
    },
  };
}

export interface Cue {
  /** Runs each action at its second. A new list replaces the one still waiting. */
  play(list: readonly (readonly [at: number, run: () => void])[]): void;
  stop(): void;
}

/** A queue of actions on the clock of the frame loop. Without motion all of them run at once. */
export function cue(): Cue {
  let left: (readonly [number, () => void])[] = [];
  let at = 0;
  const step: Step = (dt) => {
    at += dt;
    while (left[0] !== undefined && left[0][0] <= at) left.shift()?.[1]();
    return left.length > 0;
  };
  return {
    play(list) {
      left = [...list];
      at = 0;
      if (reducedMotion()) {
        halt(step);
        for (const [, run] of left.splice(0)) run();
        return;
      }
      animate(step);
    },
    stop() {
      left = [];
      halt(step);
    },
  };
}

export const clamp = (value: number, from = 0, to = 1) => Math.max(from, Math.min(to, value));

export const mix = (from: number, to: number, share: number) => from + (to - from) * share;

/** 0 before `from`, 1 after `to`, a soft S between them. */
export function ease(value: number, from = 0, to = 1): number {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/** Follows a goal with a lag of `tau` seconds, the same at any frame rate. */
export const follow = (value: number, goal: number, dt: number, tau: number) =>
  goal + (value - goal) * Math.exp(-dt / tau);
