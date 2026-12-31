import { expect, type Locator, type Page, test } from "@playwright/test";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import { exportShelf } from "../src/marks/marks";
import { SHELF_KEY } from "../src/marks/store";

const DESKTOP_ONLY = "Mouse and keyboard tests only run in the desktop project";
const TOUCH_ONLY = "Touch tests only run in the phone project";

const prepared = prepareLegacy({ items: legacy, covers, linkFacts } as LegacyData);
const itemRecord = prepared.find(
  (record) =>
    record.entry.status === "published" &&
    record.links.filter((link) => link.hiddenAt === null).length >= 2,
);
if (itemRecord === undefined)
  throw new Error("Test data has no record with a second listening link");
const ITEM_PATH = `/item/${itemRecord.entry.slug}`;

interface Point {
  x: number;
  y: number;
}

interface Box extends Point {
  width: number;
  height: number;
}

interface InkFrame {
  t: number;
  present: boolean;
  clip: string | null;
  radius: number | null;
  cx: number | null;
  cy: number | null;
  left: number;
  top: number;
  width: number;
  height: number;
  offsetWidth: number;
  blot: { left: number; top: number; right: number; bottom: number } | null;
}

interface InkRecorder {
  frames: InkFrame[];
  stop: boolean;
}

interface DownProbe {
  hadDown: boolean | null;
  target: string | null;
  t: number;
  pointerType: string | null;
  pressDelayMs: number | null;
  pressDurationMs: number | null;
}

interface PressFrame {
  t: number;
  changed: boolean;
  down: boolean;
  held: boolean;
}

interface PressRecorder {
  frames: PressFrame[];
  stop: boolean;
}

interface ShelfFrame {
  t: number;
  height: number;
  top: number;
  undoFocused: boolean;
}

interface ShelfClick {
  t: number;
  label: string | null;
}

interface ShelfRecorder {
  t0: number;
  frames: ShelfFrame[];
  clicks: ShelfClick[];
  stop: boolean;
}

interface SelectFrame {
  t: number;
  present: boolean;
  opacity: number | null;
  matrix: number[] | null;
  clip: string | null;
  state: string | null;
}

interface SelectClick {
  t: number;
}

interface SelectRecorder {
  t0: number;
  frames: SelectFrame[];
  clicks: SelectClick[];
  stop: boolean;
}

interface LayoutSnapshot {
  scrollWidth: number;
  scrollX: number;
  scrollY: number;
  boxes: { name: string; x: number; y: number; width: number; height: number }[];
}

declare global {
  interface Window {
    __inkRec?: InkRecorder;
    __downProbe?: DownProbe;
    __pressRec?: PressRecorder;
    __shelfRec?: ShelfRecorder;
    __selectRec?: SelectRecorder;
    __reducedMotionViolations?: string[];
  }
}

const pageErrors = new WeakMap<Page, Error[]>();

test.beforeEach(async ({ page }) => {
  const errors: Error[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => {
    errors.push(error);
  });
});

test.afterEach(async ({ page }) => {
  const consoleErrors = (await page.consoleMessages())
    .filter((message) => message.type() === "error")
    .map((message) => message.text());
  expect(consoleErrors, "console errors").toEqual([]);
  expect(
    (pageErrors.get(page) ?? []).map((error) => error.message),
    "page errors",
  ).toEqual([]);
});

async function waitForHydration(page: Page) {
  await page.waitForFunction(
    () => {
      const nodes = document.querySelectorAll("main, main *");
      for (const node of nodes) {
        if (
          Object.keys(node).some(
            (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactContainer$"),
          )
        ) {
          return true;
        }
      }
      return false;
    },
    undefined,
    { timeout: 5000 },
  );
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, "element has a bounding box").not.toBeNull();
  if (box === null) throw new Error("Element has no bounding box");
  return box;
}

function centerOfBox(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function startInkRecorder(page: Page, selector: string) {
  await page.evaluate((selector) => {
    const frames: InkFrame[] = [];
    const started = performance.now();
    const state: InkRecorder = { frames, stop: false };
    window.__inkRec = state;
    const parseCircle = (clip: string, width: number, height: number) => {
      const match =
        /circle\(\s*(-?[\d.]+)(px|%)?\s+at\s+(-?[\d.]+)(px|%)?\s+(-?[\d.]+)(px|%)?\s*\)/.exec(clip);
      if (!match) return null;
      const number = (value: string | undefined, unit: string | undefined, size: number) => {
        const parsed = Number.parseFloat(value ?? "");
        if (!Number.isFinite(parsed)) return null;
        return unit === "%" ? (parsed / 100) * size : parsed;
      };
      const radius = number(match[1], match[2], Math.hypot(width, height) / Math.SQRT2);
      const cx = number(match[3], match[4], width);
      const cy = number(match[5], match[6], height);
      if (radius === null || cx === null || cy === null) return null;
      return { radius, cx, cy };
    };
    const tick = () => {
      const root = document.querySelector(selector);
      const ink = root?.querySelector(".ink") ?? null;
      const t = performance.now() - started;
      if (ink instanceof HTMLElement) {
        const style = getComputedStyle(ink);
        const rect = ink.getBoundingClientRect();
        const clip = style.clipPath;
        const parsed = parseCircle(clip, rect.width, rect.height);
        const blotNode = ink.querySelector(".ink-blot");
        const blotRect = blotNode?.getBoundingClientRect() ?? null;
        frames.push({
          t,
          present: true,
          clip,
          radius: parsed?.radius ?? null,
          cx: parsed?.cx ?? null,
          cy: parsed?.cy ?? null,
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          offsetWidth: ink.offsetWidth,
          blot:
            blotRect === null
              ? null
              : {
                  left: blotRect.left - rect.left,
                  top: blotRect.top - rect.top,
                  right: blotRect.right - rect.left,
                  bottom: blotRect.bottom - rect.top,
                },
        });
      } else {
        frames.push({
          t,
          present: false,
          clip: null,
          radius: null,
          cx: null,
          cy: null,
          left: 0,
          top: 0,
          width: 0,
          height: 0,
          offsetWidth: 0,
          blot: null,
        });
      }
      if (!state.stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, selector);
}

async function readInkFrames(page: Page): Promise<InkFrame[]> {
  return page.evaluate(() => {
    const recorder = window.__inkRec;
    if (recorder === undefined) return [];
    recorder.stop = true;
    return recorder.frames.slice();
  });
}

async function waitForInkAppear(page: Page, selector: string, timeout = 2500) {
  await page.waitForFunction(
    (selector) => {
      const root = document.querySelector(selector);
      return root instanceof Element && root.querySelector(".ink") !== null;
    },
    selector,
    { timeout },
  );
}

async function waitForInkSettled(page: Page, selector: string, timeout = 3000) {
  await page.waitForFunction(
    (selector) => {
      const root = document.querySelector(selector);
      const ink = root?.querySelector(".ink") ?? null;
      if (ink === null) return false;
      // On a slow machine three equal frames can come before the circle has moved: while its
      // transition is waiting or running the radius is not final.
      if (ink.getAnimations().some((animation) => animation.playState !== "finished")) return false;
      const present = (window.__inkRec?.frames ?? []).filter(
        (frame) => frame.present && frame.radius !== null,
      );
      if (present.length < 3) return false;
      const last = present.at(-1);
      if (last === undefined) return false;
      const radius = last.radius ?? 0;
      return present.slice(-3).every((frame) => Math.abs((frame.radius ?? 0) - radius) <= 0.05);
    },
    selector,
    { timeout },
  );
}

async function waitForNoInk(page: Page, selector: string, timeout = 3500) {
  await page.waitForFunction(
    (selector) => {
      const root = document.querySelector(selector);
      if (!(root instanceof Element)) return false;
      return root.querySelector(".ink") === null && !root.hasAttribute("data-held");
    },
    selector,
    { timeout },
  );
}

async function waitForElementAnimations(page: Page, selector: string) {
  await page.evaluate(async (selector) => {
    const root = document.querySelector(selector);
    if (!(root instanceof Element)) return;
    for (let round = 0; round < 4; round += 1) {
      const running = root
        .getAnimations({ subtree: true })
        .filter(
          (animation) =>
            animation.playState === "running" &&
            animation.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY,
        );
      if (running.length === 0) return;
      await Promise.all(running.map((animation) => animation.finished.catch(() => {})));
    }
  }, selector);
}

async function ensureEngine(page: Page) {
  await page.mouse.move(1, 1);
  const brand = page.locator(".brand").first();
  await brand.scrollIntoViewIfNeeded();
  const point = centerOfBox(await boxOf(brand));
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(
    () => document.querySelector(".brand")?.hasAttribute("data-held") === true,
    undefined,
    { timeout: 3000 },
  );
  await page.mouse.move(1, 1);
}

type CircleFrame = InkFrame & { radius: number; cx: number; cy: number };

function circleFrames(frames: InkFrame[]): CircleFrame[] {
  return frames.filter(
    (frame): frame is CircleFrame =>
      frame.present && frame.radius !== null && frame.cx !== null && frame.cy !== null,
  );
}

function centerInViewport(frame: InkFrame): Point {
  const scale = frame.offsetWidth > 0 ? frame.width / frame.offsetWidth : 1;
  return {
    x: frame.left + (frame.cx ?? 0) * scale,
    y: frame.top + (frame.cy ?? 0) * scale,
  };
}

async function expectHoverCircle(
  page: Page,
  selector: string,
  expectedOrigin: "pointer" | Point = "pointer",
) {
  await page.mouse.move(1, 1);
  const locator = page.locator(selector).first();
  await locator.scrollIntoViewIfNeeded();
  await waitForNoInk(page, selector);
  const point = centerOfBox(await boxOf(locator));
  await startInkRecorder(page, selector);
  await page.mouse.move(point.x, point.y);
  await waitForInkAppear(page, selector);
  await waitForInkSettled(page, selector);
  await page.mouse.move(1, 1);
  await waitForNoInk(page, selector);
  const frames = await readInkFrames(page);
  const present = circleFrames(frames);
  expect(present.length, `${selector}: ink frames`).toBeGreaterThan(3);

  const first = present[0];
  if (first === undefined) throw new Error(`${selector}: no ink frames`);
  const origin = expectedOrigin === "pointer" ? point : expectedOrigin;
  const firstCenter = centerInViewport(first);
  expect(
    Math.abs(firstCenter.x - origin.x),
    `${selector}: first circle x at ${first.clip ?? ""}`,
  ).toBeLessThanOrEqual(3);
  expect(
    Math.abs(firstCenter.y - origin.y),
    `${selector}: first circle y at ${first.clip ?? ""}`,
  ).toBeLessThanOrEqual(3);

  const maxRadius = Math.max(...present.map((frame) => frame.radius));
  expect(maxRadius, `${selector}: full radius`).toBeGreaterThan(1);
  const peakIndex = present.findIndex((frame) => frame.radius >= maxRadius - 0.01);
  expect(peakIndex, `${selector}: peak frame`).toBeGreaterThan(0);
  const growth = present.slice(0, peakIndex + 1);
  for (let index = 1; index < growth.length; index += 1) {
    const previous = growth[index - 1];
    const current = growth[index];
    if (previous === undefined || current === undefined) continue;
    expect(
      current.radius,
      `${selector}: radius grows from ${previous.radius.toFixed(2)} to ${current.radius.toFixed(2)}`,
    ).toBeGreaterThanOrEqual(previous.radius - 0.05);
  }
  const growthValues = new Set(growth.map((frame) => frame.radius.toFixed(2)));
  expect(growthValues.size, `${selector}: distinct growing radii`).toBeGreaterThanOrEqual(8);

  const peak = present[peakIndex];
  if (peak === undefined) throw new Error(`${selector}: no peak frame`);
  expect(peak.blot, `${selector}: blot rect`).not.toBeNull();
  if (peak.blot === null) throw new Error(`${selector}: no blot rect`);
  const needed = Math.hypot(
    Math.max(peak.cx - peak.blot.left, peak.blot.right - peak.cx),
    Math.max(peak.cy - peak.blot.top, peak.blot.bottom - peak.cy),
  );
  expect(peak.radius, `${selector}: radius covers the blot`).toBeGreaterThanOrEqual(needed - 1);

  const downIndex = present.findIndex(
    (frame, index) => index > peakIndex && frame.radius < maxRadius - 0.05,
  );
  expect(downIndex, `${selector}: shrinking frames after leaving`).toBeGreaterThan(-1);
  const shrink = present.slice(downIndex);
  expect(shrink.length, `${selector}: shrink frames`).toBeGreaterThan(2);
  expect(new Set(shrink.map((frame) => frame.radius.toFixed(2))).size).toBeGreaterThanOrEqual(2);
  for (let index = 1; index < shrink.length; index += 1) {
    const previous = shrink[index - 1];
    const current = shrink[index];
    if (previous === undefined || current === undefined) continue;
    expect(current.radius, `${selector}: radius shrinks without growing`).toBeLessThanOrEqual(
      previous.radius + 0.05,
    );
  }
  const smallest = Math.min(...shrink.map((frame) => frame.radius));
  expect(smallest, `${selector}: circle closes to almost nothing`).toBeLessThan(maxRadius * 0.25);
  expect(frames.at(-1)?.present, `${selector}: layer removed from the DOM`).toBe(false);
  expect(await locator.locator(".ink").count()).toBe(0);
}

async function underlinedInfo(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const hasUnderline = (root: Element): boolean => {
      const nodes: Element[] = [root, ...root.querySelectorAll("*")];
      for (const node of nodes) {
        if (getComputedStyle(node).textDecorationLine.includes("underline")) return true;
        for (const pseudo of ["::before", "::after"]) {
          if (getComputedStyle(node, pseudo).textDecorationLine.includes("underline")) return true;
        }
      }
      return false;
    };
    const links = [...document.querySelectorAll(selector)];
    return links.filter((link) => hasUnderline(link)).map((link) => link.outerHTML.slice(0, 140));
  }, selector);
}

function hasColour(value: string | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "transparent" || trimmed === "none") return false;
  const match = /^(?:rgba?|hsla?)\((.+)\)$/.exec(trimmed);
  if (match === null) return true;
  const parts = (match[1] ?? "")
    .split(/[\s,/]+/)
    .filter((part) => part !== "")
    .map((part) => Number.parseFloat(part));
  if (parts.length >= 4) return (parts[3] ?? 0) > 0;
  return parts.length >= 3 && parts.every((part) => Number.isFinite(part));
}

async function waitForAllInkGone(page: Page, timeout = 3500) {
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".ink").length === 0 &&
      document.querySelectorAll("[data-held], [data-down]").length === 0,
    undefined,
    { timeout },
  );
}

async function layoutSnapshot(page: Page, selector: string): Promise<LayoutSnapshot> {
  return page.evaluate((selector) => {
    const control = document.querySelector(selector);
    if (!(control instanceof Element)) throw new Error(`Missing control ${selector}`);
    const targets = [
      control,
      control.previousElementSibling,
      control.nextElementSibling,
      control.parentElement,
    ].filter((node): node is Element => node !== null);
    return {
      scrollWidth: document.documentElement.scrollWidth,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      boxes: targets.map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          name: `${node.tagName}.${typeof node.className === "string" ? node.className : ""}`,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        };
      }),
    };
  }, selector);
}

function expectSameLayout(label: string, before: LayoutSnapshot, after: LayoutSnapshot) {
  expect(after.scrollWidth, `${label}: scrollWidth`).toBe(before.scrollWidth);
  expect(after.scrollX, `${label}: scrollX`).toBe(before.scrollX);
  expect(after.scrollY, `${label}: scrollY`).toBe(before.scrollY);
  expect(after.boxes.length, `${label}: tracked boxes`).toBe(before.boxes.length);
  for (let index = 0; index < before.boxes.length; index += 1) {
    const a = before.boxes[index];
    const b = after.boxes[index];
    if (a === undefined || b === undefined) continue;
    expect(Math.abs(b.x - a.x), `${label}: ${a.name} x`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.y - a.y), `${label}: ${a.name} y`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.width - a.width), `${label}: ${a.name} width`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.height - a.height), `${label}: ${a.name} height`).toBeLessThanOrEqual(0.5);
  }
}

async function readTransforms(page: Page, selector: string): Promise<number[][]> {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector);
    if (!(root instanceof Element)) throw new Error(`Missing control ${selector}`);
    const matrixOf = (value: string): number[] => {
      if (value === "" || value === "none") return [1, 0, 0, 1, 0, 0];
      const matrix = /^matrix\(([^)]+)\)$/.exec(value);
      if (matrix !== null) {
        const parts = (matrix[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
        if (parts.length === 6 && parts.every((part) => Number.isFinite(part))) return parts;
      }
      const matrix3d = /^matrix3d\(([^)]+)\)$/.exec(value);
      if (matrix3d !== null) {
        const parts = (matrix3d[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
        if (parts.length === 16) {
          return [
            parts[0] ?? 1,
            parts[1] ?? 0,
            parts[4] ?? 0,
            parts[5] ?? 1,
            parts[12] ?? 0,
            parts[13] ?? 0,
          ];
        }
      }
      return [1, 0, 0, 1, 0, 0];
    };
    const out: number[][] = [];
    const walk = (node: Element) => {
      if (node.matches(".ink") || node.closest(".ink") !== null) return;
      out.push(matrixOf(getComputedStyle(node).transform));
      for (const child of node.children) walk(child);
    };
    walk(root);
    return out;
  }, selector);
}

async function installDownProbe(page: Page) {
  await page.evaluate(() => {
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!(event instanceof PointerEvent)) return;
        const target =
          event.target instanceof Element
            ? event.target.closest("a[href], button, [role='option']")
            : null;
        let pressDelayMs: number | null = null;
        let pressDurationMs: number | null = null;
        if (target instanceof Element) {
          for (const node of [target, ...target.querySelectorAll("*")]) {
            if (node instanceof Element && node.closest(".ink") === null) {
              void getComputedStyle(node).transform;
            }
          }
          target.getBoundingClientRect();
          const press = target
            .getAnimations({ subtree: true })
            .find((animation): animation is CSSTransition => {
              if (
                !(animation instanceof CSSTransition) ||
                animation.transitionProperty !== "transform"
              ) {
                return false;
              }
              const effect = animation.effect;
              if (!(effect instanceof KeyframeEffect)) return false;
              const node = effect.target;
              return node !== null && node.closest(".ink") === null;
            });
          const pressEffect = press?.effect;
          if (pressEffect instanceof KeyframeEffect) {
            const timing = pressEffect.getComputedTiming();
            pressDelayMs = Number(timing.delay ?? 0);
            pressDurationMs = Number(timing.duration ?? 0);
          }
        }
        window.__downProbe = {
          hadDown: target instanceof Element ? target.hasAttribute("data-down") : null,
          target:
            target instanceof Element
              ? typeof target.className === "string"
                ? target.className
                : target.tagName
              : null,
          t: performance.now(),
          pointerType: event.pointerType,
          pressDelayMs,
          pressDurationMs,
        };
      },
      { passive: true },
    );
  });
}

async function resetDownProbe(page: Page) {
  await page.evaluate(() => {
    window.__downProbe = {
      hadDown: null,
      target: null,
      t: 0,
      pointerType: null,
      pressDelayMs: null,
      pressDurationMs: null,
    };
  });
}

async function installPressSampler(page: Page, selector: string, resting: number[][]) {
  await page.evaluate(
    ({ selector, resting }) => {
      const frames: PressFrame[] = [];
      const recorder: PressRecorder = { frames, stop: false };
      window.__pressRec = recorder;
      const matrixOf = (value: string): number[] => {
        if (value === "" || value === "none") return [1, 0, 0, 1, 0, 0];
        const matrix = /^matrix\(([^)]+)\)$/.exec(value);
        if (matrix !== null) {
          const parts = (matrix[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
          if (parts.length === 6 && parts.every((part) => Number.isFinite(part))) return parts;
        }
        const matrix3d = /^matrix3d\(([^)]+)\)$/.exec(value);
        if (matrix3d !== null) {
          const parts = (matrix3d[1] ?? "")
            .split(",")
            .map((part) => Number.parseFloat(part.trim()));
          if (parts.length === 16) {
            return [
              parts[0] ?? 1,
              parts[1] ?? 0,
              parts[4] ?? 0,
              parts[5] ?? 1,
              parts[12] ?? 0,
              parts[13] ?? 0,
            ];
          }
        }
        return [1, 0, 0, 1, 0, 0];
      };
      const transformed = (current: number[][]): boolean => {
        const count = Math.min(resting.length, current.length);
        for (let index = 0; index < count; index += 1) {
          const a = resting[index] ?? [1, 0, 0, 1, 0, 0];
          const b = current[index] ?? a;
          const shape = Math.max(
            Math.abs((a[0] ?? 1) - (b[0] ?? 1)),
            Math.abs((a[1] ?? 0) - (b[1] ?? 0)),
            Math.abs((a[2] ?? 0) - (b[2] ?? 0)),
            Math.abs((a[3] ?? 1) - (b[3] ?? 1)),
          );
          const shift = Math.max(
            Math.abs((a[4] ?? 0) - (b[4] ?? 0)),
            Math.abs((a[5] ?? 0) - (b[5] ?? 0)),
          );
          if (shape > 0.002 || shift > 0.2) return true;
        }
        return false;
      };
      const tick = () => {
        const root = document.querySelector(selector);
        if (root instanceof HTMLElement) {
          const current: number[][] = [];
          const walk = (node: Element) => {
            if (node.matches(".ink") || node.closest(".ink") !== null) return;
            current.push(matrixOf(getComputedStyle(node).transform));
            for (const child of node.children) walk(child);
          };
          walk(root);
          frames.push({
            t: performance.now(),
            changed: transformed(current),
            down: root.hasAttribute("data-down"),
            held: root.hasAttribute("data-held"),
          });
        }
        if (!recorder.stop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { selector, resting },
  );
}

async function readPressResult(page: Page, selector: string) {
  return page.evaluate((selector) => {
    const probe = window.__downProbe;
    const recorder = window.__pressRec;
    if (recorder !== undefined) recorder.stop = true;
    const root = document.querySelector(selector);
    const first = (recorder?.frames ?? []).find(
      (frame) => probe !== undefined && frame.t >= probe.t && frame.changed,
    );
    return {
      hadDown: probe?.hadDown ?? null,
      target: probe?.target ?? null,
      pointerType: probe?.pointerType ?? null,
      firstMs: first !== undefined && probe !== undefined ? first.t - probe.t : null,
      pressDelayMs: probe?.pressDelayMs ?? null,
      pressDurationMs: probe?.pressDurationMs ?? null,
      downNow: root instanceof Element && root.hasAttribute("data-down"),
      heldNow: root instanceof Element && root.hasAttribute("data-held"),
    };
  }, selector);
}

async function waitForPressChange(page: Page) {
  await page.waitForFunction(
    () => {
      const probe = window.__downProbe;
      const recorder = window.__pressRec;
      if (probe === undefined || probe.hadDown === null || recorder === undefined) return false;
      const changed = recorder.frames.some((frame) => frame.t >= probe.t && frame.changed);
      return changed || performance.now() - probe.t > 140;
    },
    undefined,
    { timeout: 1500 },
  );
}

async function checkMousePress(page: Page, selector: string) {
  await page.mouse.move(1, 1);
  const locator = page.locator(selector).first();
  await locator.scrollIntoViewIfNeeded();
  const point = centerOfBox(await boxOf(locator));
  await page.mouse.move(point.x, point.y);
  await waitForInkAppear(page, selector);
  await waitForElementAnimations(page, selector);
  await resetDownProbe(page);
  await page.mouse.down();
  await page.waitForFunction(() => (window.__downProbe?.t ?? 0) > 0, undefined, {
    timeout: 1000,
    polling: 10,
  });
  const result = await readPressResult(page, selector);
  expect(result.hadDown, `${selector}: data-down set in the pointerdown task`).toBe(true);
  expect(result.downNow, `${selector}: data-down stays while held`).toBe(true);
  expect(result.pressDelayMs, `${selector}: transform starts on pointerdown`).toBe(0);
  expect(result.pressDurationMs, `${selector}: transform transition`).not.toBeNull();
  expect(result.pressDurationMs ?? 0, `${selector}: positive transform duration`).toBeGreaterThan(
    0,
  );
  expect(
    result.pressDurationMs ?? Number.POSITIVE_INFINITY,
    `${selector}: transform completes within 100 ms`,
  ).toBeLessThanOrEqual(100);
  await page.mouse.move(1, 1);
  await page.mouse.up();
  const cleared = await page.evaluate((selector) => {
    const root = document.querySelector(selector);
    return root instanceof Element && root.hasAttribute("data-down");
  }, selector);
  expect(cleared, `${selector}: data-down cleared on release`).toBe(false);
}

async function checkMouseCancel(page: Page, selector: string) {
  await page.mouse.move(1, 1);
  const locator = page.locator(selector).first();
  await locator.scrollIntoViewIfNeeded();
  const point = centerOfBox(await boxOf(locator));
  await page.mouse.move(point.x, point.y);
  await waitForInkAppear(page, selector);
  await page.mouse.down();
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.hasAttribute("data-down") === true,
    selector,
    { timeout: 1000 },
  );
  await page.evaluate((selector) => {
    const root = document.querySelector(selector) ?? document;
    root.dispatchEvent(
      new PointerEvent("pointercancel", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        button: 0,
      }),
    );
  }, selector);
  const cleared = await page.evaluate((selector) => {
    const root = document.querySelector(selector);
    return root instanceof Element && root.hasAttribute("data-down");
  }, selector);
  expect(cleared, `${selector}: data-down cleared on pointercancel`).toBe(false);
  await page.mouse.move(1, 1);
  await page.mouse.up();
  await waitForNoInk(page, selector);
}

test("1. hovering controls grows the colour circle from the pointer and leaving removes it", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await page.goto("/");
  await waitForHydration(page);
  for (const selector of ["header nav a", ".another", "h1 a", ".patch .block"]) {
    await expectHoverCircle(page, selector);
  }
  await page.goto(ITEM_PATH);
  await waitForHydration(page);
  for (const selector of [".back", ".also a"]) {
    await expectHoverCircle(page, selector);
  }
});

test("1b. hovering the brand grows the circle from the headphones icon", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await page.goto("/");
  await waitForHydration(page);
  await page.mouse.move(1, 1);
  const brand = page.locator(".brand").first();
  await brand.scrollIntoViewIfNeeded();
  const svgBox = await brand.locator("svg").first().boundingBox();
  if (svgBox === null) throw new Error("Brand icon has no box");
  const origin = { x: svgBox.x + svgBox.width / 2, y: svgBox.y + svgBox.height / 2 };
  await expectHoverCircle(page, ".brand", origin);
});

test("2. hover keeps text, accessible names and leaves no link underlined; current nav keeps its blot", async ({
  page,
  hasTouch,
}) => {
  for (const path of ["/", "/catalog", ITEM_PATH, "/saved"]) {
    await page.goto(path);
    await waitForHydration(page);
    expect(await underlinedInfo(page, "a[href]"), `${path}: underlines before hover`).toEqual([]);
    if (!hasTouch) {
      const links = page.locator("a[href]");
      const count = await links.count();
      for (let index = 0; index < count; index += 1) {
        const link = links.nth(index);
        if (!(await link.isVisible())) continue;
        if (await link.evaluate((node) => node.classList.contains("skip"))) continue;
        await link.hover();
        const underlined = await link.evaluate((node) => {
          const nodes: Element[] = [node, ...node.querySelectorAll("*")];
          for (const item of nodes) {
            if (getComputedStyle(item).textDecorationLine.includes("underline")) return true;
            for (const pseudo of ["::before", "::after"]) {
              if (getComputedStyle(item, pseudo).textDecorationLine.includes("underline")) {
                return true;
              }
            }
          }
          return false;
        });
        expect(underlined, `${path}: link ${index} underlined during hover`).toBe(false);
      }
      await page.mouse.move(1, 1);
    }
    if (path === "/catalog" || path === "/saved") {
      const current = page.locator("header nav a[aria-current]");
      await expect(current).toHaveCount(1);
      const before = await current.evaluate((node) => ({
        underline: getComputedStyle(node).textDecorationLine.includes("underline"),
        beforeBg: getComputedStyle(node, "::before").backgroundColor,
      }));
      expect(before.underline).toBe(false);
      expect(hasColour(before.beforeBg), `${path}: current nav coloured`).toBe(true);
      if (!hasTouch) {
        await current.hover();
        await waitForInkAppear(page, "header nav a[aria-current]");
        const during = await current.evaluate((node) => {
          const blot = node.querySelector(".ink-blot");
          return {
            underline: getComputedStyle(node).textDecorationLine.includes("underline"),
            blotBg: blot === null ? null : getComputedStyle(blot).backgroundColor,
          };
        });
        expect(during.underline).toBe(false);
        expect(hasColour(during.blotBg), `${path}: current nav blot is coloured`).toBe(true);
        await page.mouse.move(1, 1);
        await waitForNoInk(page, "header nav a[aria-current]");
      }
    }
  }
  if (hasTouch) return;

  const controlPages: [string, string[]][] = [
    ["/", [".brand", "header nav a", "h1 a", ".another", ".patch .block"]],
    [ITEM_PATH, [".back", ".also a"]],
  ];
  for (const [path, selectors] of controlPages) {
    await page.goto(path);
    await waitForHydration(page);
    await page.mouse.move(1, 1);
    for (const selector of selectors) {
      const locator = page.locator(selector).first();
      await locator.scrollIntoViewIfNeeded();
      await waitForNoInk(page, selector);
      const beforeText = await locator.evaluate((node) => node.textContent);
      const beforeAria = await locator.ariaSnapshot();
      const point = centerOfBox(await boxOf(locator));
      await page.mouse.move(point.x, point.y);
      await waitForInkAppear(page, selector);
      const duringText = await locator.evaluate((node) => node.textContent);
      const duringAria = await locator.ariaSnapshot();
      expect(duringText, `${selector}: textContent during hover`).toBe(beforeText);
      expect(duringAria, `${selector}: accessible name during hover`).toBe(beforeAria);
      await page.mouse.move(1, 1);
      await waitForNoInk(page, selector);
      const afterText = await locator.evaluate((node) => node.textContent);
      const afterAria = await locator.ariaSnapshot();
      expect(afterText, `${selector}: textContent after hover`).toBe(beforeText);
      expect(afterAria, `${selector}: accessible name after hover`).toBe(beforeAria);
    }
  }
});

test("3. leaving in the middle of growth reverses without a radius jump over 35 % of full", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await page.goto("/");
  await waitForHydration(page);
  const cases: [string, string][] = [
    ["/", "header nav a"],
    ["/", ".patch .block"],
    [ITEM_PATH, ".also a"],
  ];
  let loaded = "/";
  for (const [path, selector] of cases) {
    if (path !== loaded) {
      await page.goto(path);
      await waitForHydration(page);
      loaded = path;
    }
    await page.mouse.move(1, 1);
    const locator = page.locator(selector).first();
    await locator.scrollIntoViewIfNeeded();
    await waitForNoInk(page, selector);
    const point = centerOfBox(await boxOf(locator));

    const result = await locator.evaluate((el, center) => {
      el.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          pointerType: "mouse",
          clientX: center.x,
          clientY: center.y,
        }),
      );
      const layer = el.querySelector<HTMLElement>(".ink");
      if (layer === null) throw new Error("No ink layer after pointerover");
      const radius = () => {
        const clip = getComputedStyle(layer).clipPath;
        const match = /circle\(\s*(-?[\d.]+)(px|%)?\s+at\s+/.exec(clip);
        if (match === null) throw new Error(`Bad clip-path: ${clip}`);
        const value = Number(match[1]);
        return match[2] === "%"
          ? (value / 100) * (Math.hypot(layer.offsetWidth, layer.offsetHeight) / Math.SQRT2)
          : value;
      };
      const transition = () =>
        layer
          .getAnimations()
          .find(
            (animation): animation is CSSTransition =>
              animation instanceof CSSTransition && animation.transitionProperty === "clip-path",
          );
      void getComputedStyle(layer).clipPath;
      const growth = transition();
      if (growth === undefined) return null;
      const growthEffect = growth.effect;
      if (!(growthEffect instanceof KeyframeEffect)) return null;
      growth.pause();
      const timing = growthEffect.getTiming();
      const duration = Number(timing.duration);
      const delay = Number(timing.delay);
      growth.currentTime = delay + duration;
      const fullRadius = radius();
      growth.currentTime = delay + duration / 3;
      const before = radius();
      el.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          pointerType: "mouse",
          relatedTarget: null,
          clientX: center.x,
          clientY: center.y,
        }),
      );
      void getComputedStyle(layer).clipPath;
      const reverse =
        layer
          .getAnimations()
          .find(
            (animation): animation is CSSTransition =>
              animation !== growth &&
              animation instanceof CSSTransition &&
              animation.transitionProperty === "clip-path",
          ) ?? transition();
      if (reverse === undefined) return { fullRadius, before, samples: null };
      const reverseEffect = reverse.effect;
      if (!(reverseEffect instanceof KeyframeEffect)) {
        return { fullRadius, before, samples: null };
      }
      reverse.pause();
      const reverseTiming = reverseEffect.getTiming();
      const end = Number(reverseTiming.delay) + Number(reverseTiming.duration);
      const samples = Array.from({ length: 21 }, (_, index) => {
        reverse.currentTime = (end * index) / 20;
        return radius();
      });
      reverse.finish();
      return { fullRadius, before, samples };
    }, point);
    expect(result, `${selector}: growth transition`).not.toBeNull();
    if (result === null) throw new Error(`${selector}: no ink transition`);
    expect(result.fullRadius, `${selector}: full radius`).toBeGreaterThan(1);
    expect(result.before, `${selector}: left during growth`).toBeGreaterThan(
      result.fullRadius * 0.35,
    );
    expect(result.before, `${selector}: did not finish growing before leaving`).toBeLessThan(
      result.fullRadius * 0.95,
    );
    expect(result.samples, `${selector}: reverse transition`).not.toBeNull();
    const samples = result.samples ?? [];
    expect(samples.length, `${selector}: reverse samples`).toBeGreaterThan(1);
    expect(
      Math.abs((samples[0] ?? Number.NaN) - result.before),
      `${selector}: reverse starts where growth stopped`,
    ).toBeLessThanOrEqual(1);
    expect(Math.max(...samples), `${selector}: did not finish growing before leaving`).toBeLessThan(
      result.fullRadius * 0.95,
    );
    let maxJump = 0;
    for (let index = 1; index < samples.length; index += 1) {
      const previous = samples[index - 1] ?? Number.NaN;
      const current = samples[index] ?? Number.NaN;
      expect(current, `${selector}: shrinks`).toBeLessThanOrEqual(previous + 1);
      maxJump = Math.max(maxJump, Math.abs(current - previous));
    }
    expect(
      maxJump / result.fullRadius,
      `${selector}: largest radius jump ${maxJump.toFixed(2)} of ${result.fullRadius.toFixed(2)}`,
    ).toBeLessThanOrEqual(0.35);
    expect(samples.at(-1) ?? Number.NaN, `${selector}: closes`).toBeLessThan(1);
    await page.mouse.move(1, 1);
    await waitForNoInk(page, selector);
  }
});

test("4. hover never changes document scrollWidth or the boxes of a control and its neighbours", async ({
  page,
}) => {
  const pages: [string, string[]][] = [
    ["/", [".brand", "header nav a", ".another", "h1 a", ".patch .block"]],
    [ITEM_PATH, [".back", ".also a"]],
  ];
  for (const [path, selectors] of pages) {
    await page.goto(path);
    await waitForHydration(page);
    for (const selector of selectors) {
      await page.mouse.move(1, 1);
      await waitForAllInkGone(page);
      const locator = page.locator(selector).first();
      await locator.scrollIntoViewIfNeeded();
      const before = await layoutSnapshot(page, selector);
      const point = centerOfBox(await boxOf(locator));
      await startInkRecorder(page, selector);
      await page.mouse.move(point.x, point.y);
      await waitForInkAppear(page, selector);
      await waitForInkSettled(page, selector);
      const during = await layoutSnapshot(page, selector);
      expectSameLayout(`${selector} hovered`, before, during);
      await page.mouse.move(1, 1);
      await waitForNoInk(page, selector);
      await readInkFrames(page);
      const after = await layoutSnapshot(page, selector);
      expectSameLayout(`${selector} after hover`, before, after);
    }
  }
});

test("5. pointerdown transforms the control within 100 ms before release; cancel and release clear it", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  const cases: [string, string[]][] = [
    [
      "/",
      [
        ".brand",
        "header nav a",
        "h1 a",
        ".another",
        ".action",
        ".key",
        ".toggle",
        ".patch .block",
        "a.art",
      ],
    ],
    [ITEM_PATH, [".back", ".marks button", ".also a"]],
  ];
  for (const [path, selectors] of cases) {
    await page.goto(path);
    await waitForHydration(page);
    await ensureEngine(page);
    await installDownProbe(page);
    for (const selector of selectors) {
      await checkMousePress(page, selector);
    }
    if (path === "/") {
      await checkMouseCancel(page, ".another");
    }
  }
});

test("5b. touch pointerdown transforms the control within 100 ms before release and clearing works", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, TOUCH_ONLY);
  await page.goto("/");
  await waitForHydration(page);
  await ensureEngine(page);
  const client = await page.context().newCDPSession(page);
  const sendTouch = async (type: "touchStart" | "touchEnd" | "touchCancel", point?: Point) => {
    await client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchStart" && point !== undefined ? [{ x: point.x, y: point.y, id: 1 }] : [],
    });
  };
  await installDownProbe(page);
  const cases: [string, string[]][] = [
    [
      "/",
      [
        ".brand",
        "header nav a",
        "h1 a",
        ".another",
        ".action",
        ".key",
        ".toggle",
        ".patch .block",
        "a.art",
      ],
    ],
    [ITEM_PATH, [".back", ".marks button", ".also a"]],
  ];
  let loaded = "/";
  for (const [path, selectors] of cases) {
    if (path !== loaded) {
      await page.goto(path);
      await waitForHydration(page);
      await ensureEngine(page);
      await installDownProbe(page);
      loaded = path;
    }
    for (const selector of selectors) {
      await page.mouse.move(1, 1);
      const locator = page.locator(selector).first();
      await locator.scrollIntoViewIfNeeded();
      const point = centerOfBox(await boxOf(locator));
      const resting = await readTransforms(page, selector);
      await installPressSampler(page, selector, resting);
      await resetDownProbe(page);
      await sendTouch("touchStart", point);
      await waitForPressChange(page);
      const result = await readPressResult(page, selector);
      expect(result.pointerType, `${selector}: touch pointer`).toBe("touch");
      expect(result.hadDown, `${selector}: data-down set in the touch pointerdown task`).toBe(true);
      expect(result.downNow, `${selector}: data-down stays while touch held`).toBe(true);
      expect(result.firstMs, `${selector}: touch transform within 100 ms`).not.toBeNull();
      expect(
        result.firstMs ?? Number.POSITIVE_INFINITY,
        `${selector}: touch transform delay`,
      ).toBeLessThanOrEqual(100);
      await sendTouch("touchCancel");
      await page.waitForFunction(
        (selector) => {
          const root = document.querySelector(selector);
          return (
            root instanceof Element &&
            !root.hasAttribute("data-down") &&
            !root.hasAttribute("data-held") &&
            !root.hasAttribute("data-touch")
          );
        },
        selector,
        { timeout: 1000 },
      );
    }
  }

  await page.goto("/");
  await waitForHydration(page);
  const toggle = page.locator(".toggle");
  await toggle.scrollIntoViewIfNeeded();
  const point = centerOfBox(await boxOf(toggle));
  await sendTouch("touchStart", point);
  await page.waitForFunction(
    () => document.querySelector(".toggle")?.hasAttribute("data-down") === true,
    undefined,
    { timeout: 1000 },
  );
  await sendTouch("touchEnd");
  await page.waitForFunction(
    () => {
      const root = document.querySelector(".toggle");
      return (
        root instanceof Element &&
        !root.hasAttribute("data-down") &&
        !root.hasAttribute("data-held") &&
        !root.hasAttribute("data-touch")
      );
    },
    undefined,
    { timeout: 1000 },
  );
});

test("6. Tab focus opens the circle from the centre, Enter navigates and a mouse click leaves no stuck circle", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await page.goto("/");
  await waitForHydration(page);
  await page.mouse.move(1, 1);

  const brand = page.locator(".brand").first();
  // The logo is the one control whose circle comes from its drawing, not from its middle.
  const brandCenter = centerOfBox(await boxOf(brand.locator("> svg")));
  await startInkRecorder(page, ".brand");
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(brand).toBeFocused();
  await waitForInkAppear(page, ".brand");
  await page.waitForFunction(
    () => (window.__inkRec?.frames ?? []).filter((f) => f.present).length >= 2,
  );
  const brandFrames = circleFrames(await readInkFrames(page));
  const brandFirst = brandFrames[0];
  expect(brandFirst).toBeDefined();
  if (brandFirst === undefined) throw new Error("No keyboard circle for brand");
  const brandCircle = centerInViewport(brandFirst);
  expect(Math.abs(brandCircle.x - brandCenter.x)).toBeLessThanOrEqual(3);
  expect(Math.abs(brandCircle.y - brandCenter.y)).toBeLessThanOrEqual(3);

  const catalog = page.locator("header nav a").first();
  await catalog.scrollIntoViewIfNeeded();
  const catalogCenter = centerOfBox(await boxOf(catalog));
  await startInkRecorder(page, "header nav a");
  await page.keyboard.press("Tab");
  await expect(catalog).toBeFocused();
  await waitForInkAppear(page, "header nav a");
  await page.waitForFunction(
    () => (window.__inkRec?.frames ?? []).filter((f) => f.present).length >= 2,
  );
  const catalogFrames = circleFrames(await readInkFrames(page));
  const catalogFirst = catalogFrames[0];
  expect(catalogFirst).toBeDefined();
  if (catalogFirst === undefined) throw new Error("No keyboard circle for nav link");
  const catalogCircle = centerInViewport(catalogFirst);
  expect(Math.abs(catalogCircle.x - catalogCenter.x)).toBeLessThanOrEqual(3);
  expect(Math.abs(catalogCircle.y - catalogCenter.y)).toBeLessThanOrEqual(3);

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
  await waitForAllInkGone(page);

  await page.goto("/");
  await waitForHydration(page);
  await page.mouse.move(1, 1);
  const another = page.locator(".another");
  await another.scrollIntoViewIfNeeded();
  const point = centerOfBox(await boxOf(another));
  await page.mouse.move(point.x, point.y);
  await waitForInkAppear(page, ".another");
  await page.mouse.click(point.x, point.y);
  await page.mouse.move(1, 1);
  await waitForAllInkGone(page);
  const stuck = await page.evaluate(() => ({
    ink: document.querySelectorAll(".ink").length,
    held: document.querySelectorAll("[data-held]").length,
    down: document.querySelectorAll("[data-down]").length,
  }));
  expect(stuck).toEqual({ ink: 0, held: 0, down: 0 });
});

test("7. touch tap and release leave no ink, data-held or data-touch behind", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, TOUCH_ONLY);
  await page.goto("/");
  await waitForHydration(page);
  const client = await page.context().newCDPSession(page);
  const tap = async (point: Point) => {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: point.x, y: point.y, id: 1 }],
    });
    await page.waitForFunction(
      () => {
        const active = document.querySelector("[data-down]");
        return active !== null && active.querySelector(".ink") !== null;
      },
      undefined,
      { timeout: 1000 },
    );
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const cases: [string, string][] = [
    ["/", ".another"],
    ["/", ".key"],
    ["/", ".toggle"],
    [ITEM_PATH, ".marks button"],
  ];
  let loaded = "/";
  for (const [path, selector] of cases) {
    if (path !== loaded) {
      await page.goto(path);
      await waitForHydration(page);
      loaded = path;
    }
    const locator = page.locator(selector).first();
    await locator.scrollIntoViewIfNeeded();
    const point = centerOfBox(await boxOf(locator));
    await tap(point);
    await page.waitForFunction(
      (selector) => {
        const root = document.querySelector(selector);
        if (!(root instanceof Element)) return false;
        return (
          root.querySelector(".ink") === null &&
          !root.hasAttribute("data-held") &&
          !root.hasAttribute("data-down") &&
          !root.hasAttribute("data-touch")
        );
      },
      selector,
      { timeout: 3500 },
    );
    const leftovers = await page.evaluate(() => ({
      ink: document.querySelectorAll(".ink").length,
      held: document.querySelectorAll("[data-held]").length,
      down: document.querySelectorAll("[data-down]").length,
      touch: document.querySelectorAll("[data-touch]").length,
    }));
    expect(leftovers, `${selector}: sticky state after tap`).toEqual({
      ink: 0,
      held: 0,
      down: 0,
      touch: 0,
    });
  }

  await page.goto("/");
  await waitForHydration(page);
  const navLink = page.locator("header nav a").first();
  await navLink.scrollIntoViewIfNeeded();
  const navPoint = centerOfBox(await boxOf(navLink));
  await tap(navPoint);
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
  await waitForAllInkGone(page);
  const afterNav = await page.evaluate(() => ({
    ink: document.querySelectorAll(".ink").length,
    held: document.querySelectorAll("[data-held]").length,
    down: document.querySelectorAll("[data-down]").length,
    touch: document.querySelectorAll("[data-touch]").length,
  }));
  expect(afterNav).toEqual({ ink: 0, held: 0, down: 0, touch: 0 });
});

test("8. a control removed while held during client navigation leaves no orphan layers", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await page.goto("/");
  await waitForHydration(page);
  await ensureEngine(page);
  const block = page.locator(".patch .block").first();
  await block.scrollIntoViewIfNeeded();
  const href = await block.getAttribute("href");
  expect(href).toMatch(/^\/item\//);
  const point = centerOfBox(await boxOf(block));
  await page.mouse.move(point.x, point.y);
  await waitForInkAppear(page, ".patch .block");
  await page.mouse.down();
  await expect(page.locator(".patch .block").first()).toHaveAttribute("data-down", "");
  await expect(page.locator(".patch .block").first()).toHaveAttribute("data-held", "");
  await page.evaluate(() => {
    const target = document.querySelector(".patch .block");
    if (target instanceof HTMLElement) target.click();
  });
  await expect(page).toHaveURL(new RegExp(`${href ?? "/item/"}$`));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.mouse.move(1, 1);
  await page.mouse.up();
  await waitForAllInkGone(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const leftovers = await page.evaluate(() => ({
    ink: document.querySelectorAll(".ink").length,
    blot: document.querySelectorAll(".ink-blot").length,
    held: document.querySelectorAll("[data-held]").length,
    down: document.querySelectorAll("[data-down]").length,
  }));
  expect(leftovers).toEqual({ ink: 0, blot: 0, held: 0, down: 0 });
});

test("9. reduced motion changes colour at once and runs no positive animation on any control type", async ({
  page,
  hasTouch,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const violations: string[] = [];
    window.__reducedMotionViolations = violations;
    const tick = () => {
      for (const animation of document.getAnimations()) {
        const effect = animation.effect;
        const timing = effect?.getTiming();
        const raw = timing?.duration;
        const duration = typeof raw === "number" ? raw : Number(raw ?? 0);
        if (duration > 0 && animation.playState === "running") {
          const pseudo = effect instanceof KeyframeEffect ? effect.pseudoElement : null;
          const target =
            effect instanceof KeyframeEffect && effect.target instanceof Element
              ? `${effect.target.tagName}.${typeof effect.target.className === "string" ? effect.target.className : ""}`
              : "?";
          const entry = `${pseudo ?? ""}|${target}|${animation.playState}|${duration}`;
          if (!violations.includes(entry)) violations.push(entry);
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  const runningAnimations = () =>
    page.evaluate(() =>
      document.getAnimations().flatMap((animation) => {
        const effect = animation.effect;
        const timing = effect?.getTiming();
        const raw = timing?.duration;
        const duration = typeof raw === "number" ? raw : Number(raw ?? 0);
        if (duration <= 0 || animation.playState !== "running") return [];
        const pseudo = effect instanceof KeyframeEffect ? effect.pseudoElement : null;
        const target =
          effect instanceof KeyframeEffect && effect.target instanceof Element
            ? `${effect.target.tagName}.${typeof effect.target.className === "string" ? effect.target.className : ""}`
            : "?";
        return [`${pseudo ?? ""}|${target}|${animation.playState}|${duration}`];
      }),
    );
  const violations = () => page.evaluate(() => window.__reducedMotionViolations ?? []);
  const inkState = (selector: string) =>
    page.evaluate((selector) => {
      const root = document.querySelector(selector);
      const ink = root?.querySelector(".ink");
      if (!(ink instanceof HTMLElement)) {
        return {
          present: false,
          clip: null,
          blot: null,
          held: root instanceof Element && root.hasAttribute("data-held"),
        };
      }
      const blot = ink.querySelector(".ink-blot");
      return {
        present: true,
        clip: getComputedStyle(ink).clipPath,
        blot: blot instanceof Element ? getComputedStyle(blot).backgroundColor : null,
        held: root instanceof Element && root.hasAttribute("data-held"),
      };
    }, selector);

  if (hasTouch) {
    const client = await page.context().newCDPSession(page);
    const sendTouch = async (type: "touchStart" | "touchCancel", point?: Point) => {
      await client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchStart" && point !== undefined ? [{ x: point.x, y: point.y, id: 1 }] : [],
      });
    };
    const cases: [string, string[]][] = [
      ["/", [".another", ".key", ".toggle", "header nav a"]],
      [ITEM_PATH, [".marks button", ".back", ".also a"]],
    ];
    let loaded = "";
    for (const [path, selectors] of cases) {
      if (path !== loaded) {
        await page.goto(path);
        await waitForHydration(page);
        loaded = path;
      }
      for (const selector of selectors) {
        const locator = page.locator(selector).first();
        await locator.scrollIntoViewIfNeeded();
        const point = centerOfBox(await boxOf(locator));
        await sendTouch("touchStart", point);
        const during = await inkState(selector);
        expect(during.present, `${selector}: colour appears on touch`).toBe(true);
        expect(during.clip, `${selector}: colour is open at once`).toBe("none");
        expect(hasColour(during.blot), `${selector}: blot is coloured`).toBe(true);
        expect(await runningAnimations(), `${selector}: no running animations on press`).toEqual(
          [],
        );
        await sendTouch("touchCancel");
        await page.waitForFunction(
          (selector) => {
            const root = document.querySelector(selector);
            return (
              root instanceof Element &&
              root.querySelector(".ink") === null &&
              !root.hasAttribute("data-held")
            );
          },
          selector,
          { timeout: 1000 },
        );
        expect(await runningAnimations(), `${selector}: no running animations after leave`).toEqual(
          [],
        );
        expect(await violations(), `${selector}: animation violations`).toEqual([]);
      }
    }
    expect(await violations(), "touch reduced motion violations").toEqual([]);
    return;
  }

  const cases: [string, string[]][] = [
    [
      "/",
      [
        ".brand",
        "header nav a",
        "h1 a",
        ".another",
        ".action",
        ".key",
        ".toggle",
        ".patch .block",
        "a.art",
      ],
    ],
    [ITEM_PATH, [".back", ".marks button", ".also a"]],
  ];
  for (const [path, selectors] of cases) {
    await page.goto(path);
    await waitForHydration(page);
    expect(await violations(), `${path}: page load animations`).toEqual([]);
    await page.evaluate(() => {
      document.addEventListener(
        "click",
        (event) => {
          if (event.target instanceof Element && event.target.closest("a[href]") !== null) {
            event.preventDefault();
          }
        },
        true,
      );
    });
    await page.mouse.move(1, 1);
    for (const selector of selectors) {
      const locator = page.locator(selector).first();
      await locator.scrollIntoViewIfNeeded();
      const point = centerOfBox(await boxOf(locator));
      await page.mouse.move(point.x, point.y);
      const during = await inkState(selector);
      expect(during.present, `${selector}: colour appears on hover at once`).toBe(true);
      expect(during.clip, `${selector}: colour open without a circle animation`).toBe("none");
      expect(hasColour(during.blot), `${selector}: blot coloured`).toBe(true);
      expect(await runningAnimations(), `${selector}: no running animations on hover`).toEqual([]);

      await page.mouse.move(1, 1);
      const left = await inkState(selector);
      expect(left.present, `${selector}: layer removed at once on leaving`).toBe(false);
      expect(left.held, `${selector}: not held after leaving`).toBe(false);
      expect(await runningAnimations(), `${selector}: no animations after leaving`).toEqual([]);

      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      const pressed = await page.evaluate((selector) => {
        const root = document.querySelector(selector);
        return root instanceof Element && root.hasAttribute("data-down");
      }, selector);
      expect(pressed, `${selector}: data-down at once on press`).toBe(true);
      expect(await runningAnimations(), `${selector}: no running animations on press`).toEqual([]);
      await page.mouse.move(1, 1);
      await page.mouse.up();
      const released = await page.evaluate((selector) => {
        const root = document.querySelector(selector);
        return root instanceof Element && root.hasAttribute("data-down");
      }, selector);
      expect(released, `${selector}: data-down cleared on release`).toBe(false);
      expect(await runningAnimations(), `${selector}: no running animations after release`).toEqual(
        [],
      );

      await page.mouse.move(point.x, point.y);
      const beforeClick = await page.evaluate((selector) => {
        const root = document.querySelector(selector);
        return root instanceof Element ? root.getAttribute("aria-pressed") : null;
      }, selector);
      await page.mouse.down();
      await page.mouse.up();
      const afterClick = await page.evaluate((selector) => {
        const root = document.querySelector(selector);
        return root instanceof Element ? root.getAttribute("aria-pressed") : null;
      }, selector);
      if (selector === ".toggle" || selector === ".key" || selector === ".marks button") {
        expect(afterClick, `${selector}: state flips at once`).not.toBe(beforeClick);
      }
      expect(await runningAnimations(), `${selector}: no running animations on click`).toEqual([]);
      await page.mouse.move(1, 1);
      const afterClickLeft = await inkState(selector);
      expect(afterClickLeft.present, `${selector}: no layer left after click and leaving`).toBe(
        false,
      );
      expect(await violations(), `${selector}: animation violations`).toEqual([]);
    }
  }

  await page.goto("/catalog");
  await waitForHydration(page);
  expect(await violations(), "catalog reduced motion load").toEqual([]);
  await page.evaluate(() => {
    document.addEventListener(
      "click",
      (event) => {
        if (event.target instanceof Element && event.target.closest("a[href]") !== null) {
          event.preventDefault();
        }
      },
      true,
    );
  });
  const select = page.locator('select[name="topic"]');
  await select.scrollIntoViewIfNeeded();
  const selectPoint = centerOfBox(await boxOf(select));
  await page.mouse.click(selectPoint.x, selectPoint.y);
  const listbox = page.getByRole("listbox", { name: "Тема", exact: true });
  await expect(listbox).toBeVisible();
  expect(await runningAnimations(), "select: no animations when opening").toEqual([]);
  const option = listbox.getByRole("option").nth(1);
  await option.hover();
  const optionInk = await option.evaluate((node) => {
    const ink = node.querySelector(".ink");
    return ink instanceof HTMLElement ? getComputedStyle(ink).clipPath : null;
  });
  expect(optionInk).toBe("none");
  expect(await runningAnimations(), "option: no animations on hover").toEqual([]);
  await option.click();
  await expect(listbox).toBeHidden();
  expect(await runningAnimations(), "select: no animations when closing").toEqual([]);
  expect(await violations(), "catalog reduced motion violations").toEqual([]);
});

interface OwnLink {
  url: string;
  title: string;
}

async function seedShelfOnce(page: Page, links: OwnLink[]) {
  await page.addInitScript(
    ({ key, value }) => {
      if (localStorage.getItem("__motion_shelf_seeded__") !== null) return;
      localStorage.setItem(key, value);
      localStorage.setItem("__motion_shelf_seeded__", "1");
    },
    { key: SHELF_KEY, value: exportShelf({ marks: {}, links, pending: {} }) },
  );
}

async function startShelfRecorder(page: Page) {
  await page.evaluate(() => {
    const t0 = performance.now();
    const recorder: ShelfRecorder = { t0, frames: [], clicks: [], stop: false };
    window.__shelfRec = recorder;
    document.addEventListener(
      "click",
      (event) => {
        const target = event.target instanceof Element ? event.target.closest("button") : null;
        recorder.clicks.push({
          t: performance.now() - t0,
          label: target instanceof HTMLElement ? target.getAttribute("aria-label") : null,
        });
      },
      true,
    );
    const tick = () => {
      const list = document.querySelector(".shelf-list");
      const active = document.activeElement;
      recorder.frames.push({
        t: performance.now() - t0,
        height: list instanceof Element ? list.getBoundingClientRect().height : 0,
        top: document.querySelector("#shelf-heading")?.getBoundingClientRect().top ?? 0,
        undoFocused:
          active instanceof HTMLElement &&
          (active.getAttribute("aria-label") ?? "").startsWith("Вернуть"),
      });
      if (!recorder.stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function countHeightChanges(
  frames: ShelfFrame[],
  fromT: number,
  toT = Number.POSITIVE_INFINITY,
): number {
  let changes = 0;
  for (let index = 1; index < frames.length; index += 1) {
    const previous = frames[index - 1];
    const current = frames[index];
    if (previous === undefined || current === undefined) continue;
    const middle = (previous.t + current.t) / 2;
    if (middle < fromT || middle > toT) continue;
    if (Math.abs(current.height - previous.height) > 0.05) changes += 1;
  }
  return changes;
}

/** How far the shelf heading travelled on the screen: it stands above everything that folds. */
function screenDrift(frames: ShelfFrame[]): number {
  const tops = frames.map((frame) => frame.top);
  return Math.max(...tops) - Math.min(...tops);
}

test("10. a removed shelf link keeps its place, undo and focus work, and the left places fold over frames without moving the screen", async ({
  page,
}) => {
  const links: OwnLink[] = Array.from({ length: 10 }, (_, index) => ({
    url: `https://example.org/shelf/${index + 1}`,
    title: `Ссылка ${index + 1}`,
  }));
  await seedShelfOnce(page, links);
  await page.goto("/saved");
  await waitForHydration(page);
  await expect(page.locator(".shelf-list .shelf-link")).toHaveCount(links.length);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const last = links.at(-1);
  const beforeLast = links.at(-2);
  if (last === undefined || beforeLast === undefined) throw new Error("No shelf links");
  const firstButton = page.getByRole("button", { name: `Убрать «${last.title}»`, exact: true });
  await firstButton.scrollIntoViewIfNeeded();
  const initialHeight = await page.evaluate(
    () => document.querySelector(".shelf-list")?.getBoundingClientRect().height ?? 0,
  );
  const scrollBefore = await page.evaluate(() => window.scrollY);
  expect(scrollBefore, "page is scrolled before removal").toBeGreaterThan(0);
  await page.mouse.move(1, 1);
  const firstPoint = centerOfBox(await boxOf(firstButton));
  await page.mouse.move(firstPoint.x, firstPoint.y);
  await startShelfRecorder(page);

  await page.mouse.click(firstPoint.x, firstPoint.y);
  const secondButton = page.getByRole("button", {
    name: `Убрать «${beforeLast.title}»`,
    exact: true,
  });
  const secondPoint = centerOfBox(await boxOf(secondButton));
  await page.mouse.move(secondPoint.x, secondPoint.y);
  await page.mouse.click(secondPoint.x, secondPoint.y);
  await page.waitForFunction(
    () => {
      const recorder = window.__shelfRec;
      if (recorder === undefined) return false;
      const frames = recorder.frames;
      const click = recorder.clicks.at(-1);
      const lastFrame = frames.at(-1);
      if (click === undefined || lastFrame === undefined) return false;
      return lastFrame.undoFocused && lastFrame.t - click.t > 600;
    },
    undefined,
    { timeout: 5000 },
  );
  const result = await page.evaluate(() => {
    const recorder = window.__shelfRec;
    if (recorder === undefined) return null;
    recorder.stop = true;
    return {
      t0: recorder.t0,
      frames: recorder.frames.slice(),
      clicks: recorder.clicks.slice(),
    };
  });
  if (result === null) throw new Error("No shelf recorder");
  const removes = result.clicks.filter((click) => click.label?.startsWith("Убрать"));
  expect(removes.length, "two remove clicks recorded").toBeGreaterThanOrEqual(2);
  const heightDrift = Math.max(
    ...result.frames.map((frame) => Math.abs(frame.height - initialHeight)),
  );
  expect(heightDrift, "a removed row keeps its place").toBeLessThanOrEqual(0.5);
  expect(screenDrift(result.frames), "the screen stays while rows are removed").toBeLessThanOrEqual(
    0.5,
  );

  const latestUndo = page.getByRole("button", {
    name: `Вернуть «${beforeLast.title}»`,
    exact: true,
  });
  await expect(latestUndo).toBeFocused();
  await latestUndo.click();
  await expect(page.locator(".shelf-list .shelf-link")).toHaveCount(links.length - 1);
  await expect(
    page.getByRole("button", { name: `Убрать «${beforeLast.title}»`, exact: true }),
  ).toBeFocused();
  const firstUndo = page.getByRole("button", {
    name: `Вернуть «${last.title}»`,
    exact: true,
  });
  await firstUndo.click();
  await expect(page.locator(".shelf-list .shelf-link")).toHaveCount(links.length);
  await expect(
    page.getByRole("button", { name: `Убрать «${last.title}»`, exact: true }),
  ).toBeFocused();
  const restoredUrls = await page
    .locator(".shelf-list .shelf-link")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  expect(restoredUrls).toEqual(links.map((link) => link.url));

  // The left places go away together with the next added link: the list folds, the screen stays.
  for (const link of links.slice(-3)) {
    await page.getByRole("button", { name: `Убрать «${link.title}»`, exact: true }).click();
  }
  await page.getByLabel("Адрес", { exact: true }).fill("https://example.org/shelf/new");
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 600)));
  await startShelfRecorder(page);
  await page.keyboard.press("Enter");
  await expect(page.locator(".shelf-list .shelf-link")).toHaveCount(links.length - 2);
  await page.waitForFunction(() => {
    const frames = window.__shelfRec?.frames ?? [];
    const lastFrame = frames.at(-1);
    return lastFrame !== undefined && lastFrame.t > 1000;
  });
  const folding = await page.evaluate(() => {
    const recorder = window.__shelfRec;
    if (recorder === undefined) return [];
    recorder.stop = true;
    return recorder.frames.slice();
  });
  expect(countHeightChanges(folding, 0), "folding: changing frames").toBeGreaterThanOrEqual(8);
  expect(folding.at(-1)?.height ?? 0, "the places are gone").toBeLessThan(initialHeight - 40);
  expect(screenDrift(folding), "the screen stays while the places fold").toBeLessThanOrEqual(0.5);
});

async function startSelectRecorder(page: Page) {
  await page.evaluate(() => {
    const t0 = performance.now();
    const recorder: SelectRecorder = { t0, frames: [], clicks: [], stop: false };
    window.__selectRec = recorder;
    document.addEventListener(
      "click",
      () => {
        recorder.clicks.push({ t: performance.now() - t0 });
      },
      true,
    );
    const matrixOf = (transform: string): number[] | null => {
      if (transform === "" || transform === "none") return [1, 0, 0, 1, 0, 0];
      const matrix = /^matrix\(([^)]+)\)$/.exec(transform);
      if (matrix !== null) {
        const parts = (matrix[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
        if (parts.length === 6 && parts.every((part) => Number.isFinite(part))) return parts;
      }
      const matrix3d = /^matrix3d\(([^)]+)\)$/.exec(transform);
      if (matrix3d !== null) {
        const parts = (matrix3d[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
        if (parts.length === 16) {
          return [
            parts[0] ?? 1,
            parts[1] ?? 0,
            parts[4] ?? 0,
            parts[5] ?? 1,
            parts[12] ?? 0,
            parts[13] ?? 0,
          ];
        }
      }
      return null;
    };
    const tick = () => {
      const panel = document.querySelector(".options");
      const t = performance.now() - t0;
      if (panel instanceof HTMLElement) {
        const style = getComputedStyle(panel);
        recorder.frames.push({
          t,
          present: true,
          opacity: Number.parseFloat(style.opacity),
          matrix: matrixOf(style.transform),
          clip: style.clipPath,
          state: panel.getAttribute("data-state"),
        });
      } else {
        recorder.frames.push({
          t,
          present: false,
          opacity: null,
          matrix: null,
          clip: null,
          state: null,
        });
      }
      if (!recorder.stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function matrixDeltas(a: number[] | null, b: number[] | null): { shape: number; shift: number } {
  const left = a ?? [1, 0, 0, 1, 0, 0];
  const right = b ?? [1, 0, 0, 1, 0, 0];
  let shape = 0;
  for (let index = 0; index < 4; index += 1) {
    shape = Math.max(shape, Math.abs((left[index] ?? 0) - (right[index] ?? 0)));
  }
  const shift = Math.max(
    Math.abs((left[4] ?? 0) - (right[4] ?? 0)),
    Math.abs((left[5] ?? 0) - (right[5] ?? 0)),
  );
  return { shape, shift };
}

function selectStateChanged(a: SelectFrame, b: SelectFrame): boolean {
  if (a.present !== b.present) return true;
  if (!a.present || !b.present) return false;
  if ((a.opacity ?? 0) !== (b.opacity ?? 0)) return true;
  const delta = matrixDeltas(a.matrix, b.matrix);
  if (delta.shape > 0.001 || delta.shift > 0.05) return true;
  return a.clip !== b.clip;
}

function sameSelectVisual(a: SelectFrame, b: SelectFrame): boolean {
  if (a.present !== b.present) return false;
  if (!a.present || !b.present) return true;
  const delta = matrixDeltas(a.matrix, b.matrix);
  return (
    Math.abs((a.opacity ?? 1) - (b.opacity ?? 1)) <= 0.005 &&
    delta.shape <= 0.002 &&
    delta.shift <= 0.1 &&
    a.clip === b.clip
  );
}

async function waitForSelectOpen(page: Page) {
  await expect(page.getByRole("listbox", { name: "Тема", exact: true })).toBeVisible();
  await page.waitForFunction(
    () => {
      const panel = document.querySelector(".options");
      if (!(panel instanceof HTMLElement)) return false;
      if (panel.getAttribute("data-state") !== "open") return false;
      return panel.getAnimations().every((animation) => animation.playState !== "running");
    },
    undefined,
    { timeout: 3000 },
  );
}

test("11. a select closes over frames and reopening mid-close does not jump", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await page.goto("/catalog");
  await waitForHydration(page);
  const select = page.locator('select[name="topic"]');
  const point = centerOfBox(await boxOf(select));
  await page.mouse.click(point.x, point.y);
  await waitForSelectOpen(page);

  await startSelectRecorder(page);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByRole("listbox", { name: "Тема", exact: true })).toBeHidden();
  await page.waitForFunction(
    () => {
      const frames = window.__selectRec?.frames ?? [];
      return frames.at(-1)?.present === false;
    },
    undefined,
    { timeout: 2000 },
  );
  const closeResult = await page.evaluate(() => {
    const recorder = window.__selectRec;
    if (recorder === undefined) return null;
    recorder.stop = true;
    return { frames: recorder.frames.slice(), clicks: recorder.clicks.slice() };
  });
  if (closeResult === null) throw new Error("No select recorder");
  const closeClick = closeResult.clicks[0];
  if (closeClick === undefined) throw new Error("No close click");
  const closeFrames = closeResult.frames.filter(
    (frame) => frame.present && frame.t >= closeClick.t,
  );
  expect(closeFrames.length, "select present while closing").toBeGreaterThanOrEqual(8);
  let changing = 0;
  let previous: SelectFrame | undefined;
  for (const frame of closeFrames) {
    if (previous !== undefined && selectStateChanged(previous, frame)) changing += 1;
    previous = frame;
  }
  expect(changing, "frames changing while select closes").toBeGreaterThanOrEqual(8);
  expect(closeResult.frames.at(-1)?.present).toBe(false);

  await page.mouse.click(point.x, point.y);
  await waitForSelectOpen(page);
  await startSelectRecorder(page);
  await page.mouse.click(point.x, point.y);
  await page.waitForFunction(
    () => {
      const panel = document.querySelector(".options");
      if (!(panel instanceof HTMLElement)) return false;
      if (panel.getAttribute("data-state") !== "closing") return false;
      return panel.getAnimations().some((animation) => {
        const timing = animation.effect?.getTiming();
        const raw = timing?.duration;
        const duration = typeof raw === "number" ? raw : Number(raw ?? 0);
        const current = typeof animation.currentTime === "number" ? animation.currentTime : 0;
        if (duration <= 0) return false;
        const progress = current / duration;
        return progress >= 0.2 && progress <= 0.75;
      });
    },
    undefined,
    { timeout: 1500 },
  );
  await page.mouse.click(point.x, point.y);
  await waitForSelectOpen(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const midResult = await page.evaluate(() => {
    const recorder = window.__selectRec;
    if (recorder === undefined) return null;
    recorder.stop = true;
    return { frames: recorder.frames.slice(), clicks: recorder.clicks.slice() };
  });
  if (midResult === null) throw new Error("No select recorder");
  expect(midResult.clicks.length, "close and reopen clicks").toBeGreaterThanOrEqual(2);
  const reopenClick = midResult.clicks.at(-1);
  if (reopenClick === undefined) throw new Error("No reopen click");
  const frames = midResult.frames;
  const reopenIndex = frames.findIndex((frame) => frame.t > reopenClick.t);
  expect(reopenIndex, "frames after reopen click").toBeGreaterThan(0);
  const previousFrame = frames[reopenIndex - 1];
  if (previousFrame === undefined) throw new Error("No frame before reopen");
  expect(previousFrame.present, "select stays in DOM while reopening mid-close").toBe(true);
  expect(previousFrame.state, "middle of close before reopening").toBe("closing");
  for (let index = reopenIndex; index < frames.length; index += 1) {
    const frame = frames[index];
    if (frame === undefined) continue;
    expect(frame.present, "select remains in the DOM after reopening mid-close").toBe(true);
  }
  const firstOpen = frames.slice(reopenIndex).find((frame) => frame.state === "open");
  expect(firstOpen, "select turns open after reopen click").toBeDefined();
  if (firstOpen === undefined) throw new Error("No open frame");
  const firstOpenIndex = frames.indexOf(firstOpen);
  const beforeOpen = frames[firstOpenIndex - 1];
  if (beforeOpen === undefined) throw new Error("No frame before open");
  const finalFrame = frames.at(-1);
  expect(finalFrame?.state).toBe("open");
  if (finalFrame === undefined) throw new Error("No final open frame");
  expect(
    sameSelectVisual(firstOpen, finalFrame),
    "first open frame is not snapped to the final open state",
  ).toBe(false);
  expect(
    Math.abs((firstOpen.opacity ?? 1) - (beforeOpen.opacity ?? 1)),
    "opacity does not jump at reopening",
  ).toBeLessThanOrEqual(0.4);
  const reopenDelta = matrixDeltas(firstOpen.matrix, beforeOpen.matrix);
  expect(reopenDelta.shape, "scale does not jump at reopening").toBeLessThanOrEqual(0.2);
  expect(reopenDelta.shift, "position does not jump at reopening").toBeLessThanOrEqual(4.5);
  const beforeMatrix = beforeOpen.matrix ?? [1, 0, 0, 1, 0, 0];
  const openMatrix = firstOpen.matrix ?? [1, 0, 0, 1, 0, 0];
  expect(
    (firstOpen.opacity ?? 1) - (beforeOpen.opacity ?? 1),
    "opacity moves toward open at reopening",
  ).toBeGreaterThanOrEqual(-0.05);
  expect(
    (openMatrix[5] ?? 0) - (beforeMatrix[5] ?? 0),
    "position moves toward open at reopening",
  ).toBeGreaterThanOrEqual(-0.5);
  expect(
    (openMatrix[3] ?? 1) - (beforeMatrix[3] ?? 1),
    "scale moves toward open at reopening",
  ).toBeGreaterThanOrEqual(-0.01);
  expect(finalFrame.opacity).toBe(1);
});
