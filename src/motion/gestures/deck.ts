import type { Gesture } from "../engine";
import { fly, kick, parts } from "../moves";

/** Keys of the player. The reels answer by themselves, see src/motion/deck.ts. */
export const gestures: Gesture[] = [
  {
    selector: ".deck .jump",
    press(el) {
      const r = el.matches(".back15") ? -34 : 34;
      parts(el, ".turn", (part) => {
        kick(part, { r }, 760);
      });
    },
  },
  {
    selector: ".deck .play",
    press(el) {
      parts(el, ".cap > svg, .ink > svg", (part) => {
        kick(part, { sx: 0.16, sy: 0.16 }, 620);
      });
    },
  },
  {
    selector: ".deck .deck-next",
    press: (el) => parts(el, "svg", (part) => fly(part, 14, 0)),
  },
  {
    selector: ".deck .deck-close",
    hold(el, held) {
      if (held) parts(el, "svg", (part) => kick(part, { r: 22 }, 640));
    },
  },
];
