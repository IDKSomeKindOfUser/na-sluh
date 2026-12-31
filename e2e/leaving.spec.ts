import { expect, type Page, test } from "@playwright/test";

interface Drift {
  name: string;
  frames: number;
  drift: number;
  left: boolean;
}

/** Leaves the control under the pointer and measures its circle until the layer is gone. */
async function driftOnLeave(page: Page, index: number): Promise<Drift> {
  await page.evaluate((nth) => {
    const probe = window as unknown as { leaving: Promise<unknown> };
    const control = document.querySelectorAll<HTMLElement>("[data-probe]")[nth];
    if (control === undefined) throw new Error("The control is gone");
    const ink = control.querySelector<HTMLElement>(".ink");
    const place = () => {
      const face = ink?.parentElement?.getBoundingClientRect();
      const box = ink?.getBoundingClientRect();
      return face === undefined || box === undefined
        ? [0, 0]
        : [box.left - face.left, box.top - face.top, box.right - face.right];
    };
    const start = place();
    let frames = 0;
    let drift = ink === null ? Number.POSITIVE_INFINITY : 0;
    probe.leaving = new Promise((resolve) => {
      const begun = performance.now();
      const look = () => {
        if (ink?.isConnected && performance.now() - begun < 1500) {
          if (!control.hasAttribute("data-held")) frames += 1;
          place().forEach((value, i) => {
            drift = Math.max(drift, Math.abs(value - (start[i] ?? 0)));
          });
          requestAnimationFrame(look);
          return;
        }
        resolve({
          name: `${control.tagName}.${control.className} ${control.textContent?.slice(0, 30)}`,
          frames,
          drift,
          left: ink?.isConnected ?? false,
        });
      };
      requestAnimationFrame(look);
    });
  }, index);
  await page.mouse.move(0, 0);
  return page.evaluate(() => (window as unknown as { leaving: Promise<never> }).leaving);
}

for (const path of ["/", "/catalog", "/item/podlodka", "/saved"]) {
  test(`the circle stays on its control while it closes: ${path}`, async ({ page, isMobile }) => {
    test.skip(isMobile, "A finger never leaves a control the way a pointer does");
    test.setTimeout(90_000);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    // Two controls of every kind: the same class behaves the same.
    const count = await page.evaluate(() => {
      const seen = new Map<string, number>();
      for (const el of document.querySelectorAll<HTMLElement>("main a[href], header a, button")) {
        const kind = el.className || `${el.parentElement?.tagName} ${el.tagName}`;
        const times = seen.get(kind) ?? 0;
        // The sleeve on the home page has no circle.
        if (el.matches(".skip, .art, :disabled") || !el.checkVisibility() || times === 2) continue;
        seen.set(kind, times + 1);
        el.dataset.probe = "";
      }
      return document.querySelectorAll("[data-probe]").length;
    });
    expect(count).toBeGreaterThan(5);

    const bad: Drift[] = [];
    for (let index = 0; index < count; index++) {
      const control = page.locator("[data-probe]").nth(index);
      await control.hover();
      await expect(control.locator(".ink").first()).toBeAttached();
      await page.waitForTimeout(250);
      const result = await driftOnLeave(page, index);
      if (result.drift > 1 || result.left || result.frames < 3) bad.push(result);
    }
    expect(bad).toEqual([]);
  });
}

interface ListFrame {
  t: number;
  old: number;
  painted: boolean;
}

test("the old list stays under the new one until the circle covers it", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.locator(".more .patch").evaluate((patch) => {
    window.scrollTo(0, patch.getBoundingClientRect().top + window.scrollY - innerHeight * 0.75);
  });
  const height = await page.evaluate(() => window.scrollY);
  await page.evaluate(() => {
    const probe = window as unknown as { list: ListFrame[] };
    probe.list = [];
    const begun = performance.now();
    const look = () => {
      const patch = document.querySelector(".more .patch");
      const opening = patch?.getAnimations().length ?? 0;
      const old = document.querySelectorAll(".wash > .patch").length;
      const opacity = patch === null ? 0 : Number(getComputedStyle(patch).opacity);
      probe.list.push({ t: performance.now() - begun, old, painted: opening === 0 || old > 0 });
      if (opacity < 1) probe.list.push({ t: -1, old, painted: false });
      if (performance.now() - begun < 1600) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const keys = page.locator(".key");
  await keys.nth(1).evaluate((key: HTMLElement) => key.click());
  await page.waitForTimeout(120);
  await keys.nth(2).evaluate((key: HTMLElement) => key.click());
  await page.waitForTimeout(1700);

  const frames = await page.evaluate(() => (window as unknown as { list: ListFrame[] }).list);
  expect(frames.some((frame) => frame.old > 0)).toBe(true);
  expect(frames.filter((frame) => !frame.painted)).toEqual([]);
  expect(await page.locator(".wash > *").count()).toBe(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(height);
});

test("a field draws its focus ring over frames and keeps an outline for forced colours", async ({
  page,
}) => {
  await page.goto("/catalog");
  const field = page.locator(".field", { has: page.locator('input[type="search"]') });
  const ring = () => field.evaluate((el) => Number(getComputedStyle(el, "::after").opacity));
  expect(await ring()).toBe(0);
  const motion = await field.evaluate((el) => {
    const input = el.querySelector("input");
    if (!(input instanceof HTMLInputElement)) throw new Error("No search input");
    input.focus();
    void getComputedStyle(el, "::after").opacity;
    const transition = el
      .getAnimations({ subtree: true })
      .find(
        (animation): animation is CSSTransition =>
          animation instanceof CSSTransition &&
          animation.transitionProperty === "opacity" &&
          animation.effect instanceof KeyframeEffect &&
          animation.effect.target === el &&
          animation.effect.pseudoElement === "::after",
      );
    if (transition === undefined) return null;
    const effect = transition.effect;
    if (!(effect instanceof KeyframeEffect)) return null;
    transition.pause();
    const timing = effect.getTiming();
    const duration = Number(timing.duration);
    const delay = Number(timing.delay);
    const samples = Array.from({ length: 6 }, (_, index) => {
      transition.currentTime = delay + (duration * index) / 5;
      return Number(getComputedStyle(el, "::after").opacity);
    });
    transition.finish();
    return { duration, samples };
  });
  expect(motion, "focus ring opacity transition").not.toBeNull();
  if (motion === null) throw new Error("No focus ring opacity transition");
  expect(motion.duration).toBeGreaterThanOrEqual(100);
  expect(motion.samples[0]).toBe(0);
  for (let index = 1; index < motion.samples.length - 1; index += 1) {
    expect(motion.samples[index]).toBeGreaterThan(motion.samples[index - 1] ?? 0);
    expect(motion.samples[index]).toBeLessThan(1);
  }
  expect(motion.samples.at(-1)).toBe(1);
  expect(await ring()).toBe(1);
  const outline = await field
    .locator("input")
    .evaluate((el) => `${getComputedStyle(el).outlineStyle} ${getComputedStyle(el).outlineWidth}`);
  expect(outline).toBe("solid 3px");
});
