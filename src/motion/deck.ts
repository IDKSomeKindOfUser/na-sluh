/**
 * Everything that moves in the player: the row of cassettes, the reels, the pencil, the loose
 * tape, the bookmark and the case. React says what should be, this file brings the parts there.
 * The parts wait for each other, so they never cross: the bookmark comes up before the case
 * closes, and a cassette changes only when the case is open.
 */

import { reducedMotion } from "./engine";
import { animate, clamp, ease, follow, halt, type Spring, type Step, spring } from "./spring";

export interface DeckInput {
  /** The place in the row that has to be in the bay. */
  goal: number;
  playing: boolean;
  loading: boolean;
  failed: boolean;
  asleep: boolean;
  speed: number;
}

export interface DeckMotion {
  /** Call it after React has changed the cassettes. */
  collect(): void;
  update(input: DeckInput): void;
  /** How much of the current episode is behind, 0 to 1. */
  progress(share: number): void;
  /** The reels answer a jump of the position. */
  push(forward: boolean): void;
  /** The tape is pulled by hand; `seconds` is how far it went since the last call. */
  pull(seconds: number): void;
  release(): void;
  leave(done: () => void): void;
  /** Opened again before it left: it turns back from where it is. */
  stay(): void;
  destroy(): void;
}

/** Degrees per second at normal speed. */
const PACE = 36;
/** The thickness of a cassette, the same as the height of its spine in deck.css. */
const THICK = 24;
/** A source that answers sooner than this needs no pencil. */
const PATIENCE = 0.45;
const REST = 0.012;

interface Tape {
  at: number;
  root: HTMLElement;
  face: HTMLElement;
  spine: HTMLElement;
  wheels: HTMLElement[];
  packs: HTMLElement[];
  pencil: HTMLElement;
  angle: number;
  speed: number;
  share: number;
  /** Steady turning runs without the frame loop, so a busy page cannot make it stutter. */
  cruise: { animations: Animation[]; from: number; speed: number } | null;
}

function paintWheels(tape: Tape): void {
  tape.wheels.forEach((wheel, i) => {
    wheel.style.transform = `rotate(${(tape.angle + 24 * i).toFixed(2)}deg)`;
  });
}

function startCruise(tape: Tape, speed: number): void {
  const animations = tape.wheels.map((wheel, i) => {
    const from = tape.angle + 24 * i;
    return wheel.animate(
      [{ transform: `rotate(${from}deg)` }, { transform: `rotate(${from + 360}deg)` }],
      { duration: 360_000 / speed, iterations: Number.POSITIVE_INFINITY },
    );
  });
  tape.cruise = { animations, from: tape.angle, speed };
  tape.speed = speed;
}

function angleOf({ angle, cruise }: Tape): number {
  if (cruise === null) return angle;
  const time = Number(cruise.animations[0]?.currentTime ?? 0);
  return (cruise.from + (cruise.speed * time) / 1000) % 360;
}

function stopCruise(tape: Tape): void {
  if (tape.cruise === null) return;
  const { animations } = tape.cruise;
  tape.angle = angleOf(tape);
  tape.cruise = null;
  paintWheels(tape);
  for (const animation of animations) animation.cancel();
}

function paintPacks({ packs, share }: Tape, wound = 0): void {
  const full = clamp(share + wound);
  const sizes = [Math.sqrt(1 - 0.63 * full), Math.sqrt(0.37 + 0.63 * full)];
  packs.forEach((pack, i) => {
    pack.style.transform = `scale(${(sizes[i] ?? 1).toFixed(4)})`;
  });
}

export function createDeck(root: HTMLElement, start: number): DeckMotion {
  const find = (selector: string) => root.querySelector<HTMLElement>(selector);
  const bay = find(".deck-bay") as HTMLElement;
  const bar = find(".deck-bar") as HTMLElement;
  const ticketEl = find(".deck-ticket");
  const caseEl = find(".deck-case");
  const markEl = find(".deck-case-mark");
  const slackEl = find(".deck-slack");

  let tapes: Tape[] = [];
  let input: DeckInput = {
    goal: start,
    playing: false,
    loading: false,
    failed: false,
    asleep: false,
    speed: 1,
  };
  let width = 1;
  let height = 1;
  let shelf = 0;
  let drop = 1;

  let impulse = 0;
  let coast = 0;
  let pulled = false;
  let pulledAt = 0;
  let phase = 0;
  let wound = 0;
  let waited = 0;
  /** The cassette the pencil is in. It stays in it until it has been pulled out. */
  let grip: Tape | null = null;
  let gone: (() => void) | null = null;

  function measure(): void {
    width = bay.offsetWidth;
    height = bay.offsetHeight;
    // Both boxes ride together, so the distance is right in the middle of any motion too.
    const inside = bay.getBoundingClientRect();
    const around = bar.getBoundingClientRect();
    shelf = around.top - inside.top - height / 2 - THICK / 2 + 3;
    drop = around.bottom - inside.top + 16;
    paintRow(row.value);
  }

  /** `d` is how far the cassette is from the bay: 1 on the shelf, 2 behind it, -1 taken away. */
  function pose(tape: Tape, d: number): void {
    const { root: el, face, spine } = tape;
    const seen = d > -0.97 && d < 1.98;
    el.style.visibility = seen ? "" : "hidden";
    if (!seen) return;
    el.style.zIndex = d < 0 ? "3" : "2";
    // In flight each side is drawn flat first and only then turned. Without it Firefox stops for
    // 80 ms the first time it draws text in perspective. At rest the reels spin without it.
    const flat = d !== 0 && d < 1 ? "opacity(0.999)" : "";
    face.style.filter = spine.style.filter = flat;
    if (d === 0) {
      face.style.visibility = "";
      face.style.transform = "none";
      spine.style.visibility = "hidden";
      return;
    }
    spine.style.visibility = d > 0 ? "" : "hidden";
    if (d >= 1) {
      // The next spine comes up from behind the edge when the shelf is free.
      const sunk = (THICK + 4) * ease(d - 1, 0, 0.5);
      face.style.visibility = "hidden";
      spine.style.transform = `translateY(${(shelf + sunk).toFixed(2)}px)`;
      spine.style.clipPath = sunk > 0 ? `inset(-4px -4px ${(sunk - 3).toFixed(2)}px -4px)` : "";
      return;
    }
    face.style.visibility = "";
    spine.style.clipPath = "";
    const depth = `perspective(${(2.1 * width).toFixed(0)}px)`;
    if (d > 0) {
      // From the shelf into the bay: the spine turns away, the face turns to the reader.
      const t = clamp(d / 0.76);
      const lean = ease(t, 0.1, 0.74);
      const go = ease(t, 0.05, 0.93);
      const angle = (lean * Math.PI) / 2;
      const lift = ease(t, 0, 0.24) * (1 - ease(t, 0.7, 1)) * 0.035 * width;
      const z = lift - (THICK / 2) * Math.cos(angle) - (height / 2) * Math.sin(angle);
      const side = Math.sin(Math.PI * go) * -0.012;
      const common =
        `translate(${(side * width).toFixed(2)}px,${(shelf * go).toFixed(2)}px) ` +
        `rotate(${(side * 40).toFixed(3)}deg) ${depth} translateZ(${z.toFixed(2)}px) ` +
        `rotateX(${(-90 * lean).toFixed(2)}deg)`;
      face.style.transform = `${common} translateZ(${THICK / 2}px)`;
      spine.style.transform = `${common} rotateX(90deg) translateZ(${height / 2}px)`;
      return;
    }
    // Out of the bay: first towards the reader, then down past the edge of the screen.
    const t = clamp(-d / 0.8);
    const lift = ease(t, 0, 0.36) * 0.09 * width;
    const down = ease(t, 0.16, 1) * drop;
    const side = Math.sin(Math.PI * ease(t, 0, 1)) * 0.01;
    face.style.transform =
      `translate(${(side * width).toFixed(2)}px,${down.toFixed(2)}px) ` +
      `rotate(${(side * 60).toFixed(3)}deg) ${depth} translateZ(${lift.toFixed(2)}px) ` +
      `rotateX(${(16 * ease(t, 0, 0.6)).toFixed(2)}deg) translateZ(0px)`;
  }

  function paintRow(value: number): void {
    for (const tape of tapes) pose(tape, tape.at - value);
  }

  const goals = new Map<Spring, number>();
  /** Gives a spring a new goal once, so it keeps its speed between the frames. */
  function send(part: Spring, goal: number, seconds?: number): void {
    if (goals.get(part) === goal) return;
    goals.set(part, goal);
    part.to(goal, seconds);
  }
  const there = (part: Spring) => Math.abs(part.value - (goals.get(part) ?? part.value)) < REST;

  const row = spring(paintRow, start, 1.45, 0.97);
  const slide = spring(
    (v) => {
      root.style.transform = v === 1 ? "none" : `translateY(${((1 - v) * 130).toFixed(3)}%)`;
    },
    0,
    0.62,
    0.94,
  );
  const ticket = spring(
    (v) => {
      if (ticketEl === null) return;
      ticketEl.style.visibility = v < 0.004 ? "hidden" : "visible";
      ticketEl.style.transform = `translateY(${((1 - v) * 100).toFixed(2)}%) rotate(${(-2 * ease(v, 0.6, 1)).toFixed(3)}deg)`;
    },
    0,
    0.95,
    0.72,
  );
  const cover = spring(
    (v) => {
      if (caseEl === null || markEl === null) return;
      caseEl.style.visibility = v < 0.002 ? "hidden" : "visible";
      caseEl.style.transform = `translateX(${((1 - v) * 104).toFixed(3)}%)`;
      markEl.style.transform = `translateX(${((1 - v) * -34).toFixed(2)}%) rotate(-4deg)`;
    },
    0,
    1.05,
    0.88,
  );
  const pencil = spring(() => {}, 0, 0.48);
  const slack = spring(
    (v) => {
      if (slackEl === null) return;
      const out = clamp(v);
      slackEl.style.visibility = out < 0.004 ? "hidden" : "visible";
      slackEl.style.opacity = ease(out * 6).toFixed(3);
      slackEl.style.transform = `scaleY(${(0.03 + 0.97 * v).toFixed(4)})`;
    },
    0,
    1.3,
  );

  function paintPencil(tape: Tape): void {
    const t = clamp(pencil.value);
    const { style } = tape.pencil;
    style.visibility = t < 0.004 ? "hidden" : "visible";
    if (t < 0.004) return;
    style.opacity = ease(t * 2).toFixed(3);
    style.transform =
      `translate(${(-18 * (1 - t)).toFixed(2)}px,${(-34 * (1 - t)).toFixed(2)}px) ` +
      `rotate(${(angleOf(tape) + 22 + 3 * Math.sin(phase * 2)).toFixed(2)}deg) scale(${(1.16 - 0.16 * t).toFixed(3)})`;
  }

  const tick: Step = (dt) => {
    const still = reducedMotion();
    if (gone !== null) {
      if (slide.value > 0.004) return true;
      const done = gone;
      gone = null;
      done();
      return false;
    }

    // Who waits for whom. A change of mind at any point only changes the goals.
    if (cover.value < 0.08) send(row, input.goal);
    const inBay = goals.get(row) === input.goal && there(row);
    send(ticket, input.asleep || cover.value > 0.3 ? 1 : 0, input.asleep ? 0.95 : 0.7);
    send(cover, input.asleep && inBay && ticket.value > 0.86 ? 1 : 0, input.asleep ? 1.05 : 0.8);
    send(slack, input.failed && inBay ? 1 : 0);

    waited = input.loading && inBay ? waited + dt : 0;
    const winding = waited > PATIENCE || (input.loading && slack.value > 0.02);
    const now = tapes.find(({ at }) => at === input.goal) ?? null;
    if (pencil.value < 0.004) grip = now;
    send(pencil, winding && inBay && grip === now ? 1 : 0);
    const hand = still ? 0 : ease(pencil.value, 0.58, 1);
    // Each grip pushes the pencil half a turn. A short glide connects the strokes.
    phase += dt * hand * ((2 * Math.PI) / 0.52) * (1 + 0.09 * Math.sin(phase * 0.5));
    const turn = hand * (32 + 840 * ((1 - Math.cos(phase)) / 2) ** 2);
    wound = input.loading ? wound + dt * turn * 0.0034 : follow(wound % (2 * Math.PI), 0, dt, 0.3);

    if (still) impulse = coast = 0;
    impulse *= Math.exp(-dt / 0.145);
    coast *= Math.exp(-dt / (pulled ? 0.052 : 0.19));

    let busy = false;
    for (const tape of tapes) {
      const current = tape === now;
      const steady = current && input.playing && inBay && !still && !pulled;
      const pace = steady ? PACE * input.speed : 0;
      const extra = current ? turn + impulse + coast : 0;
      if (tape.cruise !== null) {
        if (pace === tape.cruise.speed && Math.abs(extra) < 1) continue;
        stopCruise(tape);
      }
      const lag = hand > 0 ? 0.043 : input.asleep ? 0.25 : 0.082;
      tape.speed = still ? 0 : follow(tape.speed, pace + (current ? turn + impulse : 0), dt, lag);
      tape.angle += (tape.speed + (current ? coast : 0)) * dt;
      if (Math.abs(tape.speed - pace) < 0.6 && Math.abs(extra) < 1) {
        if (pace > 0) startCruise(tape, pace);
        else tape.speed = 0;
      } else busy = true;
      paintWheels(tape);
      if (current) paintPacks(tape, 0.34 * Math.sin(wound));
    }
    if (grip !== null) paintPencil(grip);
    return (
      busy ||
      input.loading ||
      pulled ||
      Math.abs(wound) > 0.002 ||
      goals.get(row) !== input.goal ||
      ![row, ticket, cover, slack, pencil].every(there) ||
      pencil.value > 0.004
    );
  };

  function collect(): void {
    const known = new Map(tapes.map((tape) => [tape.root, tape]));
    tapes = [...bay.querySelectorAll<HTMLElement>(".tape")].map((el) => {
      const old = known.get(el);
      if (old !== undefined) return old;
      const inside = (selector: string) => [...el.querySelectorAll<HTMLElement>(selector)];
      const tape: Tape = {
        at: Number(el.dataset.at),
        root: el,
        face: inside(".tape-face")[0] as HTMLElement,
        spine: inside(".tape-spine")[0] as HTMLElement,
        wheels: inside(".reel-wheel"),
        packs: inside(".reel-pack"),
        pencil: inside(".reel-pencil")[0] as HTMLElement,
        angle: 0,
        speed: 0,
        share: 0,
        cruise: null,
      };
      paintWheels(tape);
      paintPacks(tape);
      return tape;
    });
    paintRow(row.value);
  }

  goals.set(row, start);
  collect();
  measure();
  for (const part of [slide, ticket, cover, slack]) part.set(0);
  slide.to(1);
  const resize = new ResizeObserver(measure);
  resize.observe(bay);

  return {
    collect,
    update(next) {
      input = next;
      if (next.failed) coast = impulse = 0;
      animate(tick);
    },
    progress(share) {
      const tape = tapes.find(({ at }) => at === input.goal);
      if (tape === undefined || tape.share === share) return;
      tape.share = share;
      paintPacks(tape, 0.34 * Math.sin(wound));
    },
    push(forward) {
      if (reducedMotion()) return;
      impulse = clamp(impulse + (forward ? 2550 : -1950), -6000, 6000);
      animate(tick);
    },
    pull(seconds) {
      const now = performance.now();
      if (!pulled) {
        pulled = true;
        impulse = coast = 0;
      } else if (!reducedMotion()) {
        coast = clamp((seconds * 3000) / Math.max(12, now - pulledAt), -1700, 1700);
      }
      pulledAt = now;
      animate(tick);
    },
    release() {
      pulled = false;
      animate(tick);
    },
    leave(done) {
      gone = done;
      slide.to(0, 0.5);
      animate(tick);
    },
    stay() {
      if (gone === null) return;
      gone = null;
      slide.to(1);
      animate(tick);
    },
    destroy() {
      resize.disconnect();
      halt(tick);
      for (const part of [row, slide, ticket, cover, slack, pencil]) part.stop();
      for (const tape of tapes) stopCruise(tape);
    },
  };
}
