import type { Gesture } from "../engine";
import { kick, move, moving, OUT, parts, ripple } from "../moves";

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

function beat(el: HTMLElement, on: boolean) {
  parts(el, ".nod", (part) => {
    if (!on) {
      move(part, [{}, { transform: "none" }], { duration: 350, easing: OUT });
      return;
    }
    const start = move(part, [{}, { transform: "rotate(-4deg)" }], {
      duration: 280,
      easing: "ease-in-out",
    });
    if (start === undefined) return;
    start.onfinish = () => {
      if (!el.hasAttribute("data-held") || moving(part) !== start) return;
      move(
        part,
        [
          { transform: "rotate(-4deg)", easing: "ease-in-out" },
          { transform: "rotate(4deg)", easing: "ease-in-out" },
          { transform: "rotate(-4deg)" },
        ],
        { duration: 1150, easing: "linear", iterations: Number.POSITIVE_INFINITY },
      );
    };
  });
}

export const gestures: Gesture[] = [
  {
    selector: ".brand",
    origin: (el) => el.querySelector(":scope > svg"),
    hold: (el, held) => {
      if (held) clap(el, false);
      beat(el, held);
    },
    press: (el) => clap(el, true),
  },
];
