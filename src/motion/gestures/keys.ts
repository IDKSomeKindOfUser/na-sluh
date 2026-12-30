import { type Gesture, reducedMotion } from "../engine";
import { fly, type Impulse, kick, move, OUT, parts, ripple } from "../moves";

interface Point {
  x: number;
  y: number;
}

interface ClickInfo {
  el: HTMLElement;
  previous: HTMLElement | null;
  point: Point | null;
  previousRunning: boolean;
  clickedRunning: boolean;
}

let pointer: (Point & { el: HTMLElement }) | null = null;
let clickInfo: ClickInfo | null = null;

if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      const target = event.target instanceof Element ? event.target.closest(".key") : null;
      pointer =
        target instanceof HTMLElement ? { el: target, x: event.clientX, y: event.clientY } : null;
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target instanceof Element ? event.target.closest(".key") : null;
      if (!(target instanceof HTMLElement)) {
        clickInfo = null;
        pointer = null;
        return;
      }
      const group = target.closest(".keys");
      const previous = group?.querySelector<HTMLElement>('.key[aria-pressed="true"]') ?? null;
      const point =
        pointer !== null && pointer.el === target ? { x: pointer.x, y: pointer.y } : null;
      clickInfo = {
        el: target,
        previous,
        point,
        previousRunning: previous === null ? false : runningClip(previous),
        clickedRunning: runningClip(target),
      };
      pointer = null;
    },
    true,
  );
}

function floodOf(el: HTMLElement): HTMLElement | null {
  return el.querySelector<HTMLElement>(":scope > .cap > .flood");
}

function runningClip(el: HTMLElement): boolean {
  const flood = floodOf(el);
  if (flood === null) return false;
  return flood
    .getAnimations()
    .some(
      (animation) =>
        animation instanceof CSSTransition && animation.transitionProperty === "clip-path",
    );
}

/** Grows or closes the permanent colour layer. A new press takes over from where it is now. */
function paintFlood(
  flood: HTMLElement,
  entering: boolean,
  point: Point | null,
  running: boolean,
): void {
  if (reducedMotion()) return;
  const box = flood.getBoundingClientRect();
  const clamp = (value: number, size: number) => Math.max(0, Math.min(size, value));
  const x = point === null ? box.width / 2 : clamp(point.x - box.left, box.width);
  const y = point === null ? box.height / 2 : clamp(point.y - box.top, box.height);
  const r = Math.ceil(Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y))) + 6;
  const at = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
  flood.style.setProperty("--flood-x", `${x.toFixed(1)}px`);
  flood.style.setProperty("--flood-y", `${y.toFixed(1)}px`);
  flood.style.setProperty("--flood-r", `${r}px`);
  if (!running) {
    flood.style.transitionProperty = "none";
    flood.style.clipPath = `circle(${entering ? 0 : r}px at ${at})`;
    void getComputedStyle(flood).clipPath;
    flood.style.removeProperty("transition-property");
    flood.style.removeProperty("clip-path");
  }
}

/** The copy of the colour layer inside the hover layer is hidden; it does not need to move. */
function shown(part: Element): boolean {
  return part.closest(".ink .flood") === null;
}

function act(el: HTMLElement, selector: string, pose: Impulse, ms: number, delay = 0): void {
  parts(el, selector, (part) => {
    if (shown(part)) kick(part, pose, ms, delay);
  });
}

function eachShown(
  el: HTMLElement,
  selector: string,
  run: (part: Element, i: number) => void,
): void {
  parts(el, selector, (part, i) => {
    if (shown(part)) run(part, i);
  });
}

function scene(key: HTMLElement): void {
  act(key, ".bar", { y: -6, r: 5 }, 620);
  act(key, ".bar", { y: -5, r: -4 }, 760, 270);
  act(key, ".strain", { y: -4, sx: 0.2, sy: 0.2 }, 620);
  act(key, ".strain", { y: -4, sx: 0.2, sy: 0.2 }, 760, 270);
  act(key, ".lid", { y: -8, r: 13 }, 820);
  eachShown(key, ".steam", (el) =>
    move(
      el,
      [
        {},
        { transform: "translateY(-9px) scaleY(1.35)", opacity: 0, offset: 0.55 },
        { transform: "translateY(4px)", opacity: 0, offset: 0.56 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 540, easing: "ease-out", delay: 70 },
    ),
  );
  act(key, ".bottle", { sx: -0.1, sy: 0.05, r: -4 }, 700);
  act(key, ".trigger", { r: 26 }, 620);
  eachShown(key, ".puff", (el) =>
    move(
      el,
      [
        {},
        { transform: "translateX(-4px) scale(.4)", opacity: 0.4 },
        { transform: "translate(5px,-2px) scale(1.35)", opacity: 1 },
        { transform: "translate(8px,-2px)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 525 },
    ),
  );
  act(key, ".cursor", { x: -2, y: -2, sx: -0.24, sy: -0.24 }, 640);
  eachShown(key, ".click-ring", (el) => ripple(el, 1.5, 340, 155));
  act(key, ".moon", { r: -14 }, 1050);
  eachShown(key, ".star", (el, i) => kick(el, { sx: 0.4, sy: 0.4 }, 640, 60 + 110 * (i % 3)));
}

function pressKey(el: HTMLElement): void {
  const info = clickInfo !== null && clickInfo.el === el ? clickInfo : null;
  clickInfo = null;
  const chosen = el.getAttribute("aria-pressed") === "true";
  if (info !== null && chosen && info.previous !== el) {
    info.previous?.removeAttribute("data-chosen");
    el.toggleAttribute("data-chosen", el.hasAttribute("data-held"));
    const previousFlood = info.previous === null ? null : floodOf(info.previous);
    if (previousFlood !== null) paintFlood(previousFlood, false, null, info.previousRunning);
    const nextFlood = floodOf(el);
    if (nextFlood !== null) paintFlood(nextFlood, true, info.point, info.clickedRunning);
  }
  scene(el);
}

function pressAction(el: HTMLElement): void {
  const tape = el.querySelector<HTMLElement>(":scope > .cap > .tape");
  const check = el.querySelector<SVGPathElement>(":scope > .cap > svg > .check");
  if (tape !== null || check !== null) {
    if (tape !== null) {
      tape.style.transformOrigin = "left";
      move(
        tape,
        [
          { transform: "scaleX(0)", opacity: 1 },
          { transform: "scaleX(1)", opacity: 1, offset: 0.77 },
          { transform: "scaleX(1)", opacity: 0 },
        ],
        { duration: 510, easing: OUT },
      );
    }
    if (check !== null) {
      const length = getComputedStyle(check).getPropertyValue("--length").trim() || "23";
      move(
        check,
        [
          { strokeDashoffset: length, opacity: 0 },
          { opacity: 1, offset: 0.08 },
          { strokeDashoffset: 0, opacity: 1, offset: 0.64 },
          { strokeDashoffset: 0, opacity: 0 },
        ],
        { duration: 360, easing: "ease-out", delay: 325 },
      );
    }
    return;
  }
  parts(el, ".i-out", (part) => fly(part, 16, -16));
  parts(el, ".i-arrow", (part) => fly(part, 19, 0));
  parts(el, ".i-back", (part) => fly(part, -19, 0));
  parts(el, ".sound path", (part, i) => {
    if (part.closest(".ink") !== null) return;
    move(
      part,
      [
        { transform: "translateX(-6px) scaleY(.5)", opacity: 0 },
        { transform: "translateX(-2px)", opacity: 1, offset: 0.32 },
        { transform: "translateX(9px) scaleY(1.15)", opacity: 0 },
      ],
      { duration: 420, easing: "ease-out", delay: 65 + 95 * i },
    );
  });
}

export const gestures: Gesture[] = [
  {
    selector: ".key",
    hold(el, held) {
      if (!held) el.removeAttribute("data-chosen");
    },
    press: pressKey,
  },
  { selector: ".action", press: pressAction },
];
