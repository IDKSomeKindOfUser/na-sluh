import { type Gesture, reducedMotion } from "../engine";
import { fly, kick, move, moving, parts } from "../moves";

const TURN_EASING = "cubic-bezier(.18,.52,.24,1)";
const HOPS = [0, 1, 3, 2];

function turn(el: Element, degrees: number, duration: number): void {
  if (reducedMotion()) return;
  const style = getComputedStyle(el);
  const pose = new DOMMatrixReadOnly(style.transform === "none" ? undefined : style.transform);
  const angle = (Math.atan2(pose.b, pose.a) * 180) / Math.PI;
  const end = degrees > 0 ? (angle > 90 ? 720 : 360) : angle + degrees;
  moving(el)?.cancel();
  move(el, [{ transform: `rotate(${angle}deg)` }, { transform: `rotate(${end}deg)` }], {
    duration,
    easing: TURN_EASING,
  });
}

function originals(el: Element, selector: string): Element[] {
  return [...el.querySelectorAll(selector)].filter((part) => part.closest(".ink") === null);
}

export const gestures: Gesture[] = [
  {
    selector: ".art",
    press(el) {
      for (const disc of originals(el, ".record .disc")) turn(disc, 360, 665);
      for (const sleeve of originals(el, ".sleeve")) kick(sleeve, { x: -16, r: -5 }, 980);
    },
  },
  {
    selector: ".another",
    press(el) {
      parts(el, ".lane", (lane, i) => {
        const direction = i % 2 ? -1 : 1;
        move(
          lane,
          [
            { transform: "none", opacity: 1, easing: "ease-in" },
            { transform: `translate(21px,${direction * 6}px)`, opacity: 0, offset: 0.4 },
            {
              transform: `translate(-21px,${direction * 6}px) scaleY(-1)`,
              opacity: 0,
              offset: 0.41,
            },
            {
              transform: `translate(-9px,${direction * 3}px) scaleY(-1)`,
              opacity: 0.8,
              offset: 0.61,
            },
            { transform: "none", opacity: 1 },
          ],
          { duration: 515, easing: "linear", delay: (i % 2) * 52 },
        );
      });
    },
  },
  {
    selector: ".back, .section-head a, .also a, .pagination a, .error a",
    press(el) {
      parts(el, ".i-out", (icon) => fly(icon, 16, -16));
      parts(el, ".i-arrow", (icon) => fly(icon, 19, 0));
      parts(el, ".i-back", (icon) => fly(icon, -19, 0));
    },
  },
  {
    // The language switch leads to the same addresses and keeps still.
    selector:
      'header nav a[href="/catalog"]:not(.lang-switch), header nav a[href="/en/catalog"]:not(.lang-switch)',
    press(el) {
      parts(el, ".i-catalogue rect", (rect, i) => {
        kick(rect, { y: -3.5, r: -6 }, 620, (HOPS[i % 4] ?? 0) * 60);
      });
    },
  },
  {
    selector: "h1 a",
    press(el) {
      kick(el, { y: -3 }, 620);
    },
  },
];
