import type { HomeEntry } from "@/home/types";
import { reducedMotion } from "./engine";
import { animate, halt, type Step } from "./spring";

/** The sleeve flick from the «Другое» mockup: 0.648 s, retargeted from the current pose. */
const DURATION = 0.648;
/** Six sleeves: a front one, two behind and three in the crate's hidden corners. */
const RING = 6;

export type SleeveMaker = (entry: HomeEntry) => HTMLElement | null;

export interface ShuffleTurn {
  host: HTMLElement;
  makeSleeve: SleeveMaker;
  /** What the front sleeve shows before the press. */
  from: HomeEntry;
  fillersFrom: readonly [HomeEntry, HomeEntry];
  /** What the front sleeve must show after the press. */
  to: HomeEntry;
  fillersTo: readonly [HomeEntry, HomeEntry];
}

export interface ShuffleController {
  turn(turn: ShuffleTurn): void;
  /** Puts the stack back over `.art` after the record under it has changed height. */
  place(): void;
  remove(): void;
}

interface Slot {
  el: HTMLElement;
  entry: HomeEntry;
}

interface Active {
  host: HTMLElement;
  feature: HTMLElement;
  art: HTMLElement;
  stack: HTMLElement;
  makeSleeve: SleeveMaker;
  slots: Slot[];
  plan: Map<number, HomeEntry>;
  position: number;
  target: number;
  from: number;
  initial: number;
  speed: number;
  /** Wall clock instant the current flick started; keeps the 0.648 s on slow frames too. */
  started: number;
  raf: number;
  step: Step;
}

const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value));

const smooth = (value: number): number => {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
};

/** How a sleeve sits in the crate for an offset from the front, as in the mockup. */
function poseAt(index: number, position: number): number {
  return ((((index - position + 1) % RING) + RING) % RING) - 1;
}

function styleSlot(slot: Slot, offset: number): void {
  const front = clamp(-offset);
  const back = clamp(offset, 0, 3);
  slot.el.style.opacity = String(smooth((3 - back) * 1.5) * smooth((1 - front) * 3));
  slot.el.style.transform =
    `translate3d(${back * 3 - front * 7}%,${-back * 9 + front * 6}%,${-back * 42 + front * 20}px) ` +
    `rotateZ(${back * 4 - front * 7}deg) rotateX(${back * 12 - front * 99}deg) ` +
    `scale(${1 - back * 0.044})`;
  // Nearer sleeves paint over farther ones. A 3D context would sort them itself,
  // but Firefox drops frames on it when the flick starts.
  slot.el.style.zIndex = String(RING - Math.floor(offset));
}

function swapSlot(state: Active, index: number, entry: HomeEntry): void {
  const old = state.slots[index];
  if (old === undefined) return;
  const fresh = state.makeSleeve(entry);
  if (fresh === null) return;
  fresh.style.opacity = "0";
  if (old.el.parentNode === state.stack) state.stack.replaceChild(fresh, old.el);
  else state.stack.append(fresh);
  state.slots[index] = { el: fresh, entry };
}

function paint(state: Active): void {
  for (let index = 0; index < RING; index++) {
    const slot = state.slots[index];
    if (slot === undefined) continue;
    const offset = poseAt(index, state.position);
    const place = Math.round(state.position + offset);
    const wanted = state.plan.get(place);
    // A sleeve only changes its cover while it is hidden: out front or at the back.
    if (
      wanted !== undefined &&
      wanted.slug !== slot.entry.slug &&
      (offset <= -1 + 1e-4 || offset >= 3 - 1e-4)
    ) {
      swapSlot(state, index, wanted);
      const swapped = state.slots[index];
      if (swapped === undefined) continue;
      styleSlot(swapped, offset);
      continue;
    }
    styleSlot(slot, offset);
  }
}

/** Draws the stack over the cover area `.art` from the same box and the same tilt. */
function makeStack(host: HTMLElement, feature: HTMLElement, art: HTMLElement): HTMLElement {
  const stack = document.createElement("div");
  stack.className = "shuffle-stack";
  stack.setAttribute("aria-hidden", "true");
  placeStack(stack, feature, art);
  host.append(stack);
  return stack;
}

/** Rotation keeps the centre, so the transformed box gives the exact untransformed centre. */
function placeStack(stack: HTMLElement, feature: HTMLElement, art: HTMLElement): void {
  const artBox = art.getBoundingClientRect();
  const featureBox = feature.getBoundingClientRect();
  const style = getComputedStyle(art);
  const width = Number.parseFloat(style.width);
  const height = Number.parseFloat(style.height);
  stack.style.width = `${width}px`;
  stack.style.height = `${height}px`;
  stack.style.left = `${artBox.left + artBox.width / 2 - width / 2 - featureBox.left}px`;
  stack.style.top = `${artBox.top + artBox.height / 2 - height / 2 - featureBox.top}px`;
}

export function createShuffle(): ShuffleController {
  let active: Active | null = null;

  const remove = (state: Active | null): void => {
    if (state === null) return;
    if (state.raf !== 0) cancelAnimationFrame(state.raf);
    halt(state.step);
    state.stack.remove();
    if (active === state) active = null;
  };

  const start = (state: Active): void => {
    animate(state.step);
  };

  return {
    turn(turn) {
      if (reducedMotion()) {
        remove(active);
        return;
      }
      const current = active;
      if (current !== null) {
        if (current.raf !== 0) {
          cancelAnimationFrame(current.raf);
          current.raf = 0;
        }
        current.makeSleeve = turn.makeSleeve;
        const base = current.target;
        current.plan.set(base + 3, turn.to);
        current.plan.set(base + 4, turn.fillersTo[0]);
        current.plan.set(base + 5, turn.fillersTo[1]);
        current.target = base + 3;
        current.from = current.position;
        current.initial = current.speed;
        current.started = performance.now();
        // Refresh hidden slots before the first animated frame.
        paint(current);
        start(current);
        return;
      }

      const feature = turn.host.closest<HTMLElement>(".feature");
      const art = feature?.querySelector<HTMLElement>(".art") ?? null;
      if (feature === null || art === null) return;
      const stack = makeStack(turn.host, feature, art);

      const plan = new Map<number, HomeEntry>();
      plan.set(0, turn.from);
      plan.set(1, turn.fillersFrom[0]);
      plan.set(2, turn.fillersFrom[1]);
      plan.set(3, turn.to);
      plan.set(4, turn.fillersTo[0]);
      plan.set(5, turn.fillersTo[1]);

      const slots: Slot[] = [];
      let ok = true;
      for (let index = 0; index < RING; index++) {
        const offset = poseAt(index, 0);
        const place = Math.round(offset);
        const entry = plan.get(place) ?? turn.from;
        const el = turn.makeSleeve(entry);
        if (el === null) {
          ok = false;
          break;
        }
        el.style.opacity = "0";
        stack.append(el);
        slots.push({ el, entry });
      }
      if (!ok) {
        for (const slot of slots) slot.el.remove();
        stack.remove();
        return;
      }

      const state: Active = {
        host: turn.host,
        feature,
        art,
        stack,
        makeSleeve: turn.makeSleeve,
        slots,
        plan,
        position: 0,
        target: 3,
        from: 0,
        initial: 0,
        speed: 0,
        started: performance.now(),
        raf: 0,
        step: () => false,
      };

      state.step = (): boolean => {
        if (reducedMotion()) {
          remove(state);
          return false;
        }
        const t = clamp((performance.now() - state.started) / 1000 / DURATION);
        state.position =
          state.from +
          (state.target - state.from) * smooth(t) +
          DURATION * state.initial * t * (1 - t) ** 2;
        state.speed =
          ((state.target - state.from) * 6 * t * (1 - t)) / DURATION +
          state.initial * (1 - 4 * t + 3 * t * t);
        if (t >= 1) {
          state.position = state.target;
          state.speed = 0;
          paint(state);
          // Let the browser paint the final frame over the real sleeve, then take the stack away.
          state.raf = requestAnimationFrame(() => {
            state.raf = 0;
            remove(state);
          });
          return false;
        }
        paint(state);
        return true;
      };

      active = state;
      paint(state);
      start(state);
    },
    place() {
      if (active !== null) placeStack(active.stack, active.feature, active.art);
    },
    remove() {
      remove(active);
    },
  };
}

/* Decoded covers, so a sleeve never shows a blank or half-painted picture. */
const prepared = new Map<string, HTMLImageElement>();
const preparing = new Map<string, Promise<void>>();

export function primeCovers(entries: readonly HomeEntry[]): void {
  if (typeof window === "undefined") return;
  for (const entry of entries) {
    const cover = entry.cover;
    if (cover === null) continue;
    if (prepared.has(cover.src) || preparing.has(cover.src)) continue;
    const image = new Image();
    image.decoding = "async";
    image.src = cover.src;
    const ready = image
      .decode()
      .catch(
        () =>
          new Promise<void>((resolve) => {
            if (image.complete) resolve();
            else {
              image.onload = () => resolve();
              image.onerror = () => resolve();
            }
          }),
      )
      .then(() => {
        prepared.set(cover.src, image);
        preparing.delete(cover.src);
      });
    preparing.set(cover.src, ready);
  }
}
