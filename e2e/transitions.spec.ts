import { expect, type Locator, type Page, test } from "@playwright/test";

interface KeyframeSnapshot {
  clipPath?: string;
  "clip-path"?: string;
  opacity?: string | number;
  [key: string]: unknown;
}

interface AnimationSnapshot {
  pseudo: string | null;
  duration: number;
  keyframes: KeyframeSnapshot[];
}

interface AnimationLog {
  vt: AnimationSnapshot[];
  main: AnimationSnapshot[];
}

interface MotionViolation {
  pseudo: string | null;
  duration: number;
  playState: string;
}

declare global {
  interface Window {
    __vt?: { calls: number; active: number };
    __animLog?: AnimationLog;
    __motionViolations?: MotionViolation[];
  }
}

const pageErrors = new WeakMap<Page, Error[]>();

async function installViewTransitionCounter(page: Page) {
  await page.addInitScript(() => {
    const state = { calls: 0, active: 0 };
    window.__vt = state;
    const original = document.startViewTransition?.bind(document);
    if (original === undefined) return;
    document.startViewTransition = (options) => {
      state.calls += 1;
      state.active += 1;
      const transition = original(options);
      const done = () => {
        state.active = Math.max(0, state.active - 1);
      };
      transition.finished.then(done, done);
      return transition;
    };
  });
}

async function resetViewTransitionCounter(page: Page) {
  await page.evaluate(() => {
    if (window.__vt !== undefined) {
      window.__vt.calls = 0;
      window.__vt.active = 0;
    }
  });
}

async function startAnimationLog(page: Page) {
  await page.evaluate(() => {
    const log: AnimationLog = { vt: [], main: [] };
    window.__animLog = log;
    const seenVt = new WeakSet<Animation>();
    const seenMain = new WeakSet<Animation>();
    const readKeyframes = (effect: KeyframeEffect): KeyframeSnapshot[] => {
      try {
        return effect.getKeyframes().map((frame) => ({ ...frame }) as KeyframeSnapshot);
      } catch {
        return [];
      }
    };
    const tick = () => {
      for (const animation of document.getAnimations()) {
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect)) continue;
        const pseudo = effect.pseudoElement;
        if (pseudo?.startsWith("::view-transition")) {
          if (seenVt.has(animation)) continue;
          seenVt.add(animation);
          log.vt.push({
            pseudo,
            duration: Number(effect.getTiming().duration ?? 0),
            keyframes: readKeyframes(effect),
          });
        } else if (
          pseudo === null &&
          effect.target instanceof Element &&
          effect.target.tagName === "MAIN"
        ) {
          if (seenMain.has(animation)) continue;
          seenMain.add(animation);
          log.main.push({
            pseudo: null,
            duration: Number(effect.getTiming().duration ?? 0),
            keyframes: readKeyframes(effect),
          });
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function readAnimationLog(page: Page): Promise<AnimationLog> {
  return page.evaluate(() => window.__animLog ?? { vt: [], main: [] });
}

async function waitForViewTransitionAnimation(page: Page, timeout = 1500) {
  await page
    .waitForFunction(() => (window.__animLog?.vt.length ?? 0) > 0, undefined, { timeout })
    .catch(() => {});
}

async function waitForViewTransitionFinished(page: Page, timeout = 2500) {
  await page
    .waitForFunction(
      () => {
        const state = window.__vt;
        return state === undefined || state.calls === 0 || state.active === 0;
      },
      undefined,
      { timeout },
    )
    .catch(() => {});
}

function clipPathOf(frame: KeyframeSnapshot): string | null {
  const value = frame.clipPath ?? frame["clip-path"];
  return typeof value === "string" ? value : null;
}

function isCircleClip(frame: KeyframeSnapshot): boolean {
  const clip = clipPathOf(frame);
  return clip !== null && /circle\(/i.test(clip);
}

function circleCentre(clip: string): { x: number; y: number } | null {
  // Firefox writes the radius as `calc(…)`, so the brackets before "at" may be nested.
  const match = /circle\(.*?\bat\s+(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s*\)/i.exec(clip);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return { x: Number(match[1]), y: Number(match[2]) };
}

function centerOf(box: { x: number; y: number; width: number; height: number }) {
  return {
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
  };
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) throw new Error("Element has no bounding box");
  return box;
}

test.beforeEach(async ({ page }) => {
  const errors: Error[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => {
    errors.push(error);
  });
  await installViewTransitionCounter(page);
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

test("clicking Каталог runs one circle view transition from the click point", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await resetViewTransitionCounter(page);
  await startAnimationLog(page);

  const link = page.locator("header").getByRole("link", { name: "Каталог", exact: true });
  await expect(link).toBeVisible();
  const point = centerOf(await boxOf(link));
  await page.mouse.click(point.x, point.y);
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
  await waitForViewTransitionAnimation(page);
  await waitForViewTransitionFinished(page);

  const calls = await page.evaluate(() => window.__vt?.calls ?? 0);
  expect(calls).toBe(1);

  const log = await readAnimationLog(page);
  const newAnimations = log.vt.filter(
    (animation) =>
      animation.pseudo !== null && /^::view-transition-new\(.+\)$/.test(animation.pseudo),
  );
  const circleAnimations = newAnimations.filter(
    (animation) => animation.keyframes.filter(isCircleClip).length >= 2,
  );
  expect(
    circleAnimations.length,
    `view-transition-new animations: ${JSON.stringify(newAnimations)}`,
  ).toBeGreaterThan(0);

  const matching = circleAnimations.find((animation) => {
    if (animation.duration < 350 || animation.duration > 650) return false;
    return animation.keyframes.filter(isCircleClip).every((frame) => {
      const clip = clipPathOf(frame);
      const centre = clip === null ? null : circleCentre(clip);
      if (centre === null) return false;
      return Math.abs(centre.x - point.x) <= 2 && Math.abs(centre.y - point.y) <= 2;
    });
  });
  expect(
    matching,
    `expected a 350-650 ms circle at (${point.x}, ${point.y}); got ${JSON.stringify(circleAnimations)}`,
  ).toBeDefined();
});

test("clicking a catalogue card animates the cover view transition group", async ({ page }) => {
  await page.goto("/catalog");
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await resetViewTransitionCounter(page);
  await startAnimationLog(page);

  const card = page.locator(".patch .block").first();
  await expect(card).toBeVisible();
  const href = await card.getAttribute("href");
  expect(href).toMatch(/^\/item\//);
  const slug = (href ?? "").slice("/item/".length);
  const title = (await card.locator("h3").innerText()).trim();
  await card.click();
  await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
  await waitForViewTransitionAnimation(page);
  await waitForViewTransitionFinished(page);

  const log = await readAnimationLog(page);
  const name = `::view-transition-group(cover-${slug})`;
  const group = log.vt.filter((animation) => animation.pseudo === name && animation.duration > 0);
  expect(
    group.length,
    `expected ${name} to animate; got ${JSON.stringify(log.vt.map((animation) => ({ pseudo: animation.pseudo, duration: animation.duration })))}`,
  ).toBeGreaterThan(0);
});

test("a link clicked 100 ms into a view transition still opens its page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await resetViewTransitionCounter(page);

  const catalogLink = page.locator("header").getByRole("link", { name: "Каталог", exact: true });
  const savedLink = page.locator("header").getByRole("link", {
    name: "Отложенное",
    exact: true,
  });
  const catalogPoint = centerOf(await boxOf(catalogLink));
  const savedPoint = centerOf(await boxOf(savedLink));

  await page.mouse.click(catalogPoint.x, catalogPoint.y);
  await page.waitForTimeout(100);
  const state = await page.evaluate(() => ({
    calls: window.__vt?.calls ?? 0,
    active: window.__vt?.active ?? 0,
  }));
  expect(state.calls, "a view transition should have started").toBeGreaterThanOrEqual(1);
  expect(
    state.active,
    "the view transition should still be running at the second click",
  ).toBeGreaterThanOrEqual(1);

  await page.mouse.click(savedPoint.x, savedPoint.y);
  await expect(page).toHaveURL(/\/saved$/, { timeout: 5000 });
  await expect(
    page.getByRole("heading", { level: 1, name: "Отложенное", exact: true }),
  ).toBeVisible({ timeout: 5000 });
});

test("reduced motion runs no animation with positive duration during navigation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const violations: MotionViolation[] = [];
    window.__motionViolations = violations;
    const counted = new WeakSet<Animation>();
    const tick = () => {
      for (const animation of document.getAnimations()) {
        const effect = animation.effect;
        const timing = effect?.getTiming();
        const duration =
          typeof timing?.duration === "number" ? timing.duration : Number(timing?.duration ?? 0);
        if (duration > 0 && animation.playState === "running" && !counted.has(animation)) {
          counted.add(animation);
          const pseudo = effect instanceof KeyframeEffect ? effect.pseudoElement : null;
          violations.push({ pseudo, duration, playState: animation.playState });
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  const link = page.locator("header").getByRole("link", { name: "Каталог", exact: true });
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let frames = 0;
        const step = () => {
          frames += 1;
          if (frames >= 20) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
  const violations = await page.evaluate(() => window.__motionViolations ?? []);
  expect(violations).toEqual([]);
});

test("browser Back has no circle view transition, fades main in and ends at opacity 1", async ({
  page,
}) => {
  await page.goto("/");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  const homeTitle = (await heading.innerText()).trim();
  await page.waitForLoadState("networkidle");
  await page.locator("header").getByRole("link", { name: "Каталог", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
  await waitForViewTransitionFinished(page);
  await resetViewTransitionCounter(page);
  await startAnimationLog(page);

  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(homeTitle);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const main = document.querySelector("main");
        return main === null ? null : getComputedStyle(main).opacity;
      }),
    )
    .toBe("1");

  const log = await readAnimationLog(page);
  const circleOnBack = log.vt.filter((animation) => animation.keyframes.some(isCircleClip));
  expect(
    circleOnBack,
    `view transitions with a circle on back: ${JSON.stringify(circleOnBack)}`,
  ).toEqual([]);
  const mainFade = log.main.filter(
    (animation) =>
      animation.duration > 0 && animation.keyframes.some((frame) => frame.opacity !== undefined),
  );
  expect(mainFade.length, `main animations on back: ${JSON.stringify(log.main)}`).toBeGreaterThan(
    0,
  );
});

test("Другое on the home page starts no view transition", async ({ page }) => {
  await page.goto("/");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  const before = (await heading.innerText()).trim();
  await page.waitForLoadState("networkidle");
  await resetViewTransitionCounter(page);

  await page.getByRole("button", { name: "Другое", exact: true }).click();
  await expect(heading).not.toHaveText(before);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  expect(await page.evaluate(() => window.__vt?.calls ?? 0)).toBe(0);
});
