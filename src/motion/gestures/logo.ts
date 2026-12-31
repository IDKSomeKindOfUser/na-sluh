import type { Gesture } from "../engine";
import { kick, parts, ripple } from "../moves";
import { type Cue, clamp, cue, mix } from "../spring";
import { LogoActor, type ParamSpec, type Target, type Watch } from "./logo-spring";

const HEIGHTS = [4, 7, 0, 5, 8, 6, 4];

function clap(el: HTMLElement, hard: boolean) {
  const amount = hard ? 1.5 : 1;
  parts(el, ".hop", (part) => kick(part, { y: -4 * amount, sy: 0.05 }, 820));
  parts(el, ".cup", (part, i) => {
    const d = (i % 2 ? 1 : -1) * amount;
    // The cups open, then close onto the head and settle.
    kick(part, { x: 2.6 * d, r: -17 * d }, 900);
  });
  parts(el, ":scope > svg .wave", (part, i) => ripple(part, hard ? 2.8 : 2.38, 520, 45 + i * 115));
  parts(el, ".letter", (part, i) => {
    const index = i % 7;
    const h = amount * (HEIGHTS[index] ?? 0);
    kick(part, { y: -h * 0.7, sy: 0.12 }, 640, 60 + 34 * index);
  });
}

type Kind = "wear" | "side";

const U = 0;
const SQ = 1;
const TILT = 2;
const GRIP = 3;

const WEAR: readonly ParamSpec[] = [
  { seconds: 0.62, damping: 0.97 },
  { seconds: 0.42, damping: 0.42 },
  { seconds: 0.34, damping: 0.95 },
  { seconds: 0.3 },
];

const CARD = 0;
const REELS = 1;

// The mockup's card and reels are critically damped springs with omega 6.4 and 3.6.
const SIDE: readonly ParamSpec[] = [
  { seconds: 6.35 / 6.4, damping: 1 },
  { seconds: 6.35 / 3.6, damping: 1 },
];

interface BrandState {
  current: Kind | null;
  last: Kind | null;
  actor: LogoActor | null;
  cue: Cue;
  on: boolean;
  landed: boolean;
  metrics: WearMetrics | null;
}

interface WearMetrics {
  em: number;
  dx: number;
  dy: number;
  size: number;
}

const states = new WeakMap<HTMLElement, BrandState>();
const guarded = new WeakSet<HTMLElement>();

function stateOf(el: HTMLElement): BrandState {
  let state = states.get(el);
  if (state === undefined) {
    state = {
      current: null,
      last: null,
      actor: null,
      cue: cue(),
      on: false,
      landed: false,
      metrics: null,
    };
    states.set(el, state);
  }
  return state;
}

/** A long touch press must not open the browser menu over the moving logo. */
function guard(el: HTMLElement) {
  if (guarded.has(el)) return;
  guarded.add(el);
  el.addEventListener("contextmenu", (event) => {
    if (el.hasAttribute("data-down") || el.hasAttribute("data-held")) event.preventDefault();
  });
}

function measureWear(el: HTMLElement): WearMetrics {
  const em = Number.parseFloat(getComputedStyle(el).fontSize) || 16;
  const logo = el.querySelector<SVGSVGElement>(":scope > svg.i-logo");
  const head = el.querySelector<HTMLElement>(".label .letter");
  if (logo === null || head === null) return { em, dx: 0, dy: -0.02 * em, size: 1 };
  const width = logo.clientWidth || 1.42 * em;
  const logoBox = logo.getBoundingClientRect();
  const headBox = head.getBoundingClientRect();
  const dx = headBox.left + headBox.width / 2 - logoBox.left - width / 2 - 0.34 * em;
  const size = clamp((headBox.width + 0.1 * em) / (width * 0.4), 1, 1.42);
  return { em, dx, dy: -0.02 * em, size };
}

function headPose(v: readonly number[], m: WearMetrics, sign: number): string {
  const u = v[U] ?? 0;
  const sq = v[SQ] ?? 0;
  const tilt = v[TILT] ?? 0;
  const air = Math.sin(Math.PI * clamp(u));
  const hop = -0.62 * m.em * air;
  const nodY = 0.075 * m.em * tilt;
  const turn = 5 * tilt;
  const grow = mix(1, m.size, u);
  const x = m.dx * u;
  const y = m.dy * u + hop + u * (nodY + 0.09 * m.em * sq);
  const r = 9 * air * sign + turn * u;
  return `translate(${x.toFixed(3)}px, ${y.toFixed(3)}px) rotate(${r.toFixed(3)}deg) scale(${(
    grow * (1 + 0.03 * (1 - u) * sq)
  ).toFixed(4)}, ${(grow * (1 - 0.07 * sq)).toFixed(4)})`;
}

function cupPose(v: readonly number[], side: number): string {
  const u = v[U] ?? 0;
  const grip = v[GRIP] ?? 0;
  const air = Math.sin(Math.PI * clamp(u));
  const spread = 1.9 * air - grip * 0.5;
  return `translateX(${(side * spread).toFixed(3)}px) rotate(${(-side * 10 * air).toFixed(3)}deg)`;
}

function letterPose(v: readonly number[], m: WearMetrics): string {
  const u = v[U] ?? 0;
  const sq = v[SQ] ?? 0;
  const tilt = v[TILT] ?? 0;
  const nodY = 0.075 * m.em * tilt;
  const turn = 5 * tilt;
  return `translate(${(-0.34 * m.em * u).toFixed(3)}px, ${(nodY * u).toFixed(3)}px) rotate(${(
    turn * u
  ).toFixed(3)}deg) scale(${(1 + 0.06 * sq * u).toFixed(4)}, ${(1 - 0.13 * sq * u).toFixed(4)})`;
}

function wearTargets(el: HTMLElement, m: WearMetrics, sign: number): Target[] {
  const targets: Target[] = [];
  for (const logo of el.querySelectorAll(".i-logo")) {
    targets.push({ el: logo, pose: (v) => headPose(v, m, sign) });
    const cups = logo.querySelectorAll(".cup");
    cups.forEach((cup, index) => {
      const side = index % 2 === 0 ? -1 : 1;
      targets.push({ el: cup, pose: (v) => cupPose(v, side) });
    });
  }
  for (const letter of el.querySelectorAll(".label .letter:first-child")) {
    targets.push({ el: letter, pose: (v) => letterPose(v, m) });
  }
  return targets;
}

function frontPose(v: readonly number[]): string {
  const x = v[CARD] ?? 0;
  return `translateY(${(-0.12 * Math.sin(Math.PI * x)).toFixed(4)}em) rotateX(${(180 * x).toFixed(
    3,
  )}deg)`;
}

function tapePose(v: readonly number[]): string {
  const x = v[CARD] ?? 0;
  return `translateY(${(-0.12 * Math.sin(Math.PI * x)).toFixed(4)}em) rotateX(${(
    -180 + 180 * x
  ).toFixed(3)}deg)`;
}

function sideTargets(el: HTMLElement): Target[] {
  const targets: Target[] = [];
  for (const node of el.querySelectorAll(".i-logo")) {
    targets.push({ el: node, pose: frontPose });
  }
  for (const node of el.querySelectorAll(".label")) {
    targets.push({ el: node, pose: frontPose });
  }
  for (const node of el.querySelectorAll(".cassette")) {
    targets.push({ el: node, pose: tapePose });
  }
  const reels = (v: readonly number[]) => `rotate(${(300 * (v[REELS] ?? 0)).toFixed(2)}deg)`;
  for (const node of el.querySelectorAll(".hubs .reel svg")) {
    targets.push({ el: node, pose: reels });
  }
  return targets;
}

function wearWatch(state: BrandState): Watch | undefined {
  if (state.on && !state.landed) {
    return {
      param: U,
      direction: "up",
      level: 0.93,
      run: () => land(state),
    };
  }
  if (!state.on && state.landed) {
    return {
      param: U,
      direction: "down",
      level: 0.07,
      run: () => landOff(state),
    };
  }
  return undefined;
}

function land(state: BrandState) {
  if (state.current !== "wear" || state.actor === null || !state.on || state.landed) return;
  state.landed = true;
  state.actor.to({ [SQ]: { goal: 0, kick: 13 }, [GRIP]: { goal: 1 } });
  const el = state.actor;
  const nod = (goal: number) => () => {
    if (state.current !== "wear" || state.actor !== el) return;
    el.to({ [TILT]: { goal } });
  };
  state.cue.play([
    [0.34, nod(1)],
    [0.62, nod(0)],
    [0.92, nod(1)],
    [1.2, nod(0)],
  ]);
}

function landOff(state: BrandState) {
  if (state.current !== "wear" || state.actor === null || state.on || !state.landed) return;
  state.landed = false;
  state.actor.to({ [SQ]: { goal: 0, kick: 8 } });
}

function settle(el: HTMLElement, state: BrandState, kind: Kind) {
  if (state.current !== kind) return;
  state.current = null;
  state.actor = null;
  state.on = false;
  state.landed = false;
  el.removeAttribute("data-gesture");
}

function openWear(el: HTMLElement, state: BrandState) {
  guard(el);
  if (state.actor === null) {
    state.metrics = measureWear(el);
    state.actor = new LogoActor(
      WEAR,
      () => {
        const metrics = state.metrics ?? measureWear(el);
        return wearTargets(el, metrics, state.on ? 1 : -1);
      },
      () => settle(el, state, "wear"),
    );
  }
  state.on = true;
  el.setAttribute("data-gesture", "wear");
  state.actor.to({ [U]: { goal: 1, seconds: 0.72 } }, wearWatch(state));
}

function closeWear(el: HTMLElement, state: BrandState) {
  state.cue.stop();
  state.on = false;
  if (state.actor === null) return;
  state.actor.to(
    { [U]: { goal: 0, seconds: 0.66 }, [TILT]: { goal: 0 }, [GRIP]: { goal: 0 } },
    wearWatch(state),
  );
  el.setAttribute("data-gesture", "wear");
}

function openSide(el: HTMLElement, state: BrandState) {
  guard(el);
  if (state.actor === null) {
    state.actor = new LogoActor(
      SIDE,
      () => sideTargets(el),
      () => settle(el, state, "side"),
    );
  }
  el.setAttribute("data-gesture", "side");
  state.actor.to({ [CARD]: { goal: 1 }, [REELS]: { goal: 1 } });
}

function closeSide(el: HTMLElement, state: BrandState) {
  if (state.actor === null) return;
  state.actor.to({ [CARD]: { goal: 0 }, [REELS]: { goal: 0 } });
  el.setAttribute("data-gesture", "side");
}

function hold(el: HTMLElement, held: boolean) {
  const state = stateOf(el);
  if (held) {
    if (state.current === null) {
      const kind: Kind = state.last === "wear" ? "side" : "wear";
      state.last = kind;
      state.current = kind;
    }
    if (state.current === "wear") openWear(el, state);
    else openSide(el, state);
    return;
  }
  if (state.current === null) return;
  if (state.current === "wear") closeWear(el, state);
  else closeSide(el, state);
}

export const gestures: Gesture[] = [
  {
    selector: ".brand",
    origin: (el) => el.querySelector(":scope > svg"),
    hold,
    press: (el) => clap(el, true),
  },
];
