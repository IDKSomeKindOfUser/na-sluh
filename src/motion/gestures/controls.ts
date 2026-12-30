import type { Gesture } from "../engine";
import { kick, parts } from "../moves";

export const gestures: Gesture[] = [
  {
    selector: ".toggle",
    press(el) {
      parts(el, ".ball", (ball) => {
        kick(ball, { sx: 0.24, sy: -0.12 }, 560);
      });
    },
  },
];
