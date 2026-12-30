"use client";

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";

export const QUICK_MS = 150;
export const FAST_MS = 250;
export const EASE_OUT = "ease-out";
export const MOVE_EASING = "cubic-bezier(0.22,1,0.36,1)";
export const WASH_DURATION = 640;
/** The circle runs past the farthest corner, so its slow end is never seen as a leftover spot. */
export const WASH_REACH = 1.25;
export const WASH_EASING = "cubic-bezier(.22,.62,.28,1)";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia(REDUCE_QUERY).matches;
}

let paintedOnce = false;
let backgroundTimer: ReturnType<typeof setTimeout> | null = null;

const THEME_META_SELECTOR = 'meta[name="theme-color"]';
const THEME_META_OPTIONS: MutationObserverInit = {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ["name", "content"],
};

let shownThemeColor: string | null = null;
let themeMetaObserver: MutationObserver | null = null;
let ownedThemeMeta: HTMLMetaElement | null = null;

function writeThemeColor(): void {
  if (shownThemeColor === null || typeof document === "undefined") return;
  themeMetaObserver?.disconnect();
  const metas = Array.from(document.querySelectorAll<HTMLMetaElement>(THEME_META_SELECTOR));
  let meta = metas.find((item) => item !== ownedThemeMeta) ?? metas[0];
  if (meta === undefined) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    ownedThemeMeta = meta;
    document.head.append(meta);
  } else if (ownedThemeMeta !== null && ownedThemeMeta !== meta) {
    ownedThemeMeta.remove();
    ownedThemeMeta = null;
  }
  if (meta.getAttribute("content") !== shownThemeColor) {
    meta.setAttribute("content", shownThemeColor);
  }
  themeMetaObserver?.observe(document.head, THEME_META_OPTIONS);
}

/** Next re-renders the viewport meta on navigation, so put the painted colour back. */
function syncThemeColor(color: string): void {
  shownThemeColor = color;
  if (typeof document === "undefined") return;
  if (themeMetaObserver === null && typeof MutationObserver !== "undefined") {
    themeMetaObserver = new MutationObserver(() => writeThemeColor());
  }
  writeThemeColor();
}

/**
 * Paints the colour behind the page. The first paint is instant so the server
 * colour stays put; later page changes tween over 250ms.
 */
export function paintDocumentBackground(color: string, options: { instant?: boolean } = {}): void {
  syncThemeColor(color);
  const root = document.documentElement;
  const first = !paintedOnce;
  paintedOnce = true;
  if (backgroundTimer !== null) {
    clearTimeout(backgroundTimer);
    backgroundTimer = null;
  }
  if (options.instant === true || first || prefersReducedMotion()) {
    root.style.transition = "";
    root.style.backgroundColor = color;
    return;
  }
  root.style.transition = `background-color ${FAST_MS}ms ${EASE_OUT}`;
  // Let the browser record the old colour with the transition in place.
  root.getBoundingClientRect();
  root.style.backgroundColor = color;
  backgroundTimer = setTimeout(() => {
    backgroundTimer = null;
    root.style.transition = "";
  }, FAST_MS + 30);
}

export function setDocumentBackgroundInstant(color: string): void {
  paintDocumentBackground(color, { instant: true });
}

function cubicValue(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u;
}

function cubicDerivative(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * p1 + 6 * inv * u * (p2 - p1) + 3 * u * u * (1 - p2);
}

function bezierAt(x: number, x1: number, y1: number, x2: number, y2: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let u = x;
  for (let index = 0; index < 8; index++) {
    const currentX = cubicValue(u, x1, x2) - x;
    if (Math.abs(currentX) < 1e-5) return cubicValue(u, y1, y2);
    const slope = cubicDerivative(u, x1, x2);
    if (Math.abs(slope) < 1e-6) break;
    u -= currentX / slope;
  }
  let low = 0;
  let high = 1;
  for (let index = 0; index < 24; index++) {
    u = (low + high) / 2;
    if (cubicValue(u, x1, x2) < x) low = u;
    else high = u;
  }
  return cubicValue(u, y1, y2);
}

export function washProgressAt(ms: number): number {
  const x = Math.min(1, Math.max(0, ms / WASH_DURATION));
  return bezierAt(x, 0.22, 0.62, 0.28, 1);
}

/** Milliseconds until the wash circle reaches a distance from its centre. */
export function washReachMs(distance: number, radius: number): number {
  if (radius <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, distance / radius));
  if (ratio <= 0) return 0;
  if (ratio >= 1) return WASH_DURATION;
  let low = 0;
  let high = 1;
  for (let index = 0; index < 22; index++) {
    const mid = (low + high) / 2;
    if (bezierAt(mid, 0.22, 0.62, 0.28, 1) < ratio) low = mid;
    else high = mid;
  }
  return ((low + high) / 2) * WASH_DURATION;
}

export interface WashFront {
  /** Its animation: the elapsed time is read from it, so both stay on one clock. */
  circle: Animation;
  cx: number;
  cy: number;
  radius: number;
  ink: string;
}

/**
 * Keeps the old ink on text that stays on screen until a circle of the other ink
 * reaches it, so it never has to be hidden. `washes` go from the bottom layer up.
 */
export function holdInk(
  element: Element,
  washes: WashFront[],
  paintedInk: string,
): Animation | null {
  if (prefersReducedMotion()) return null;
  const rect = element.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const reach = washes.map((wash) => ({
    at:
      washReachMs(Math.hypot(x - wash.cx, y - wash.cy), wash.radius) -
      Number(wash.circle.currentTime ?? 0),
    ink: wash.ink,
  }));
  const inkAt = (time: number) =>
    reach.reduce((ink, wash) => (wash.at <= time ? wash.ink : ink), paintedInk);

  const steps = [{ at: 0, ink: inkAt(0) }];
  for (const at of reach.map((wash) => wash.at).sort((a, b) => a - b)) {
    if (at > 0 && inkAt(at) !== steps.at(-1)?.ink) steps.push({ at, ink: inkAt(at) });
  }
  const last = steps.at(-1);
  if (last === undefined || steps.length < 2) return null;
  return element.animate(
    steps.map((step) => ({
      offset: step.at / last.at,
      color: step.ink,
      "--ink": step.ink,
      easing: "steps(1, end)",
    })),
    { duration: last.at },
  );
}
