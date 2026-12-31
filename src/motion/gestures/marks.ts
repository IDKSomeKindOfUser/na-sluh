import type { Gesture } from "../engine";
import { kick, move, moving, OUT, parts, ripple } from "../moves";

const SPIN_EASING = "cubic-bezier(.18,.52,.24,1)";
const DRUM_ON_MS = 594;
const DRUM_OFF_MS = 260;

function springOf(el: Element): string {
  const value = getComputedStyle(el).getPropertyValue("--spring").replace(/\s+/g, " ").trim();
  return value === "" ? OUT : value;
}

/** The save bookmark in the header dips, as the saved list receives a record. */
function dip(): void {
  const savedNav = document.querySelector('header a[href="/saved"], header a[href="/en/saved"]');
  if (savedNav === null) return;
  parts(savedNav, ".i-bookmark", (el) => kick(el, { y: 4, sy: 0.1 }, 640));
}

/** How far a word is moved by the roll that is still running. */
function rolledBy(el: Element): number | null {
  if (moving(el)?.playState !== "running") return null;
  return new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
}

/**
 * The two words stand one row apart and roll as one drum. The texts have already changed places,
 * so a press in the middle of a roll gives each word the spot where its text is now.
 */
function rollLabel(button: Element, on: boolean): void {
  parts(button, ".drum", (drum) => {
    const word = drum.querySelector<HTMLElement>(".drum-word");
    const ghost = drum.querySelector<HTMLElement>(".drum-ghost");
    if (word === null || ghost === null) return;
    const row = ghost.offsetTop;
    const wordBy = rolledBy(word);
    const ghostBy = rolledBy(ghost);
    const wordFrom = ghostBy === null ? (on ? row : -row) : row + ghostBy;
    const ghostFrom = wordBy === null ? -row : wordBy - row;
    moving(word)?.cancel();
    moving(ghost)?.cancel();
    const timing = on
      ? { duration: DRUM_ON_MS, easing: springOf(word) }
      : { duration: DRUM_OFF_MS, easing: OUT };
    const roll = (el: Element, from: number, to: number) =>
      move(
        el,
        [{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }],
        timing,
      );
    roll(word, wordFrom, 0);
    roll(ghost, ghostFrom, on ? -2 * row : 0);
  });
}

function bookmark(button: Element, on: boolean): void {
  rollLabel(button, on);
  parts(button, ".ribbon", (el) =>
    kick(el, on ? { sy: 0.24, sx: -0.05 } : { sy: -0.14 }, on ? 760 : 480),
  );
  parts(button, ".tail", (el) => kick(el, { k: on ? 9 : -4 }, on ? 760 : 460, on ? 70 : 0));
  if (!on) return;
  dip();
  parts(button, ".dash", (el, i) => {
    const x = i % 3 ? 1 : -1;
    const y = i % 3 === 2 ? 1 : -1;
    move(
      el,
      [
        { transform: "scale(.3)", opacity: 0 },
        { transform: `translate(${x}px,${y}px)`, opacity: 1, offset: 0.3 },
        { transform: `translate(${x * 4}px,${y * 3}px) scale(.5)`, opacity: 0 },
      ],
      { duration: 305, easing: "ease-out", delay: 115 + 20 * (i % 3) },
    );
  });
}

function turn(el: Element, degrees: number, ms: number): void {
  const style = getComputedStyle(el);
  const pose = new DOMMatrixReadOnly(style.transform === "none" ? undefined : style.transform);
  const angle = (Math.atan2(pose.b, pose.a) * 180) / Math.PI;
  moving(el)?.cancel();
  const end = degrees > 0 ? (angle > 90 ? 720 : 360) : angle + degrees;
  move(el, [{ transform: `rotate(${angle}deg)` }, { transform: `rotate(${end}deg)` }], {
    duration: ms,
    easing: SPIN_EASING,
  });
}

function finish(button: Element, on: boolean): void {
  parts(button, ".spin", (el) => turn(el, on ? 360 : -115, on ? 550 : 300));
  parts(button, ".glint", (el) =>
    move(
      el,
      [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }],
      { duration: on ? 550 : 300 },
    ),
  );
  parts(button, ".echo", (el) => {
    if (on) ripple(el, 1.65, 390, 210);
    else move(el, [{}, { opacity: 0 }], { duration: 140 });
  });
}

export const gestures: Gesture[] = [
  {
    selector: ".marks .mark-want",
    press(el) {
      bookmark(el, el.getAttribute("aria-pressed") === "true");
    },
  },
  {
    selector: ".marks .mark-done",
    press(el) {
      finish(el, el.getAttribute("aria-pressed") === "true");
    },
  },
  {
    selector:
      'header a[href="/saved"]:not(.lang-switch), header a[href="/en/saved"]:not(.lang-switch)',
    press() {
      dip();
    },
  },
];
