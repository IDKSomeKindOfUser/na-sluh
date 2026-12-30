import { reducedMotion } from "./engine";

/** Soft arrival without overshoot. */
export const OUT = "cubic-bezier(.22, 1, .36, 1)";
/** Even start and stop, for things that open and close the same way. */
export const EVEN = "cubic-bezier(.4, 0, .15, 1)";

const running = new WeakMap<Element, Animation>();

interface Timing {
  duration: number;
  easing?: string;
  delay?: number;
  iterations?: number;
}

const POSE = ["transform", "opacity", "clipPath", "strokeDashoffset"] as const;

/** Plays one gesture of one part. A new one takes over from the pose painted right now. */
export function move(
  el: Element,
  frames: Keyframe[],
  { duration, easing = "ease-in-out", delay = 0, iterations = 1 }: Timing,
): Animation | undefined {
  if (reducedMotion()) return undefined;
  const previous = running.get(el);
  let steps = frames;
  if (previous?.playState === "running" || previous?.playState === "paused") {
    const style = getComputedStyle(el);
    const start: Keyframe = { ...frames[0] };
    for (const name of POSE) {
      if (frames.some((frame) => name in frame)) start[name] = style[name];
    }
    steps = [start, ...frames.slice(1)];
    previous.cancel();
  }
  const animation = el.animate(steps, { duration, delay, easing, iterations, fill: "backwards" });
  running.set(el, animation);
  return animation;
}

/** The gesture started by `move`, while it is still the current one. */
export function moving(el: Element): Animation | undefined {
  return running.get(el);
}

// A press is an impulse on a damped spring: a quick start, one peak, a soft return.
const DAMPING = 0.62;
const IMPULSE = Array.from({ length: 49 }, (_, i) => {
  const w = 5 / DAMPING;
  const wd = w * Math.sqrt(1 - DAMPING ** 2);
  const at = (t: number) => Math.exp(-5 * t) * Math.sin(wd * t);
  return i === 48 ? 0 : at(i / 48) / at(Math.atan2(wd, 5) / wd);
});
const kicks = new WeakMap<Element, Animation[]>();

export interface Impulse {
  x?: number;
  y?: number;
  /** Rotation, degrees. */
  r?: number;
  /** Skew along x, degrees. */
  k?: number;
  /** Extra scale at the peak: 0.1 is 10 %. */
  sx?: number;
  sy?: number;
}

/** Impulses add up, so a repeated press gives more energy and never snaps the part back. */
export function kick(
  el: Element,
  { x = 0, y = 0, r = 0, k = 0, sx = 0, sy = 0 }: Impulse,
  duration = 700,
  delay = 0,
): Animation | undefined {
  if (reducedMotion()) return undefined;
  const alive = (kicks.get(el) ?? []).filter((animation) => animation.playState === "running");
  if (alive.length > 2) return undefined;
  const frames = IMPULSE.map((v) => ({
    transform:
      `translate(${(x * v).toFixed(3)}px,${(y * v).toFixed(3)}px) rotate(${(r * v).toFixed(3)}deg) ` +
      `skewX(${(k * v).toFixed(3)}deg) scale(${(1 + sx * v).toFixed(4)},${(1 + sy * v).toFixed(4)})`,
  }));
  const animation = el.animate(frames, { duration, delay, easing: "linear", composite: "add" });
  kicks.set(el, [...alive, animation]);
  return animation;
}

/** A ring that runs outwards and fades. */
export function ripple(el: Element, end: number, duration: number, delay = 0): void {
  move(
    el,
    [
      { transform: "scale(.6)", opacity: 0 },
      { transform: "scale(.95)", opacity: 0.95, offset: 0.2 },
      { transform: `scale(${end})`, opacity: 0 },
    ],
    { duration, easing: "ease-out", delay },
  );
}

/** An arrow leaves through one edge and returns through the opposite one. */
export function fly(el: Element, x: number, y: number): void {
  const at = (n: number) => `translate(${x * n}px,${y * n}px)`;
  move(
    el,
    [
      { transform: "none", opacity: 1, easing: "ease-in" },
      { transform: at(1), opacity: 0, offset: 0.4 },
      { transform: at(-1), opacity: 0, offset: 0.41, easing: OUT },
      { transform: "none", opacity: 1 },
    ],
    { duration: 560, easing: "linear" },
  );
}

export function parts(el: Element, selector: string, run: (part: Element, i: number) => void) {
  [...el.querySelectorAll(selector)].forEach(run);
}
