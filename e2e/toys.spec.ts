import { expect, type Page, test } from "@playwright/test";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";

const prepared = prepareLegacy({ items: legacy, covers, linkFacts } as LegacyData);
const coverRecord = prepared.find(
  (record) =>
    record.entry.status === "published" &&
    record.entry.cover !== null &&
    record.links.some((link) => link.hiddenAt === null),
);
if (coverRecord === undefined) {
  throw new Error("Test data has no published record with a cover and a visible link");
}
const ITEM_PATH = `/item/${coverRecord.entry.slug}`;
const EMPTY_PATH = `/catalog?q=${encodeURIComponent("щщщъ")}`;

function disc(page: Page) {
  return page.locator(".detail .feature > .art .record .disc");
}

/** The disc's angle in the plane, degrees, from the matrix the browser painted. */
function angle(page: Page): Promise<number> {
  return disc(page).evaluate((node) => {
    const transform = getComputedStyle(node).transform;
    if (transform === "none") return 0;
    const matrix = new DOMMatrixReadOnly(transform);
    return (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
  });
}

/** Shortest signed turn from one angle to another, degrees. */
function turn(from: number, to: number): number {
  return ((((to - from + 540) % 360) + 360) % 360) - 180;
}

async function dragDisc(page: Page, degrees: number, steps = 12) {
  const box = await disc(page).boundingBox();
  if (box === null) throw new Error("The disc has no box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const radius = box.width * 0.44;
  await page.mouse.move(cx + radius, cy);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    const a = ((degrees * Math.PI) / 180) * (step / steps);
    await page.mouse.move(cx + radius * Math.cos(a), cy + radius * Math.sin(a));
  }
  return { cx, cy, radius };
}

async function settledAngle(page: Page): Promise<number> {
  let previous = await angle(page);
  let stable = 0;
  for (let i = 0; i < 80; i += 1) {
    await page.waitForTimeout(100);
    const current = await angle(page);
    if (Math.abs(turn(previous, current)) < 0.05) stable += 1;
    else stable = 0;
    previous = current;
    if (stable >= 3) break;
  }
  return previous;
}

test("dragging the disc turns it with the pointer, and it coasts to rest", async ({ page }) => {
  await page.goto(ITEM_PATH);
  await expect(disc(page)).toBeVisible();
  expect(await disc(page).getAttribute("role")).toBeNull();
  expect(await disc(page).getAttribute("tabindex")).toBeNull();
  expect(await angle(page)).toBeCloseTo(0, 1);

  await dragDisc(page, 60);
  const held = await angle(page);
  expect(Math.abs(turn(0, held) - 60)).toBeLessThan(6);

  await page.mouse.up();
  const released = await angle(page);
  await page.waitForTimeout(150);
  const coasting = await angle(page);
  expect(turn(0, coasting)).toBeGreaterThan(turn(0, released) + 5);

  const rest = await settledAngle(page);
  await page.waitForTimeout(400);
  expect(Math.abs(turn(rest, await angle(page)))).toBeLessThan(0.05);
});

test("grabbing the spinning disc stops it under the hand without a jump", async ({ page }) => {
  await page.goto(ITEM_PATH);
  const { cx, cy, radius } = await dragDisc(page, 70, 6);
  await page.mouse.up();
  await page.mouse.move(cx + radius, cy);
  await page.mouse.down();
  const caught = await angle(page);
  await page.waitForTimeout(350);
  const stopped = await angle(page);
  expect(Math.abs(turn(caught, stopped))).toBeLessThan(0.5);

  const a = (40 * Math.PI) / 180 / 4;
  for (let step = 1; step <= 4; step += 1) {
    await page.mouse.move(cx + radius * Math.cos(a * step), cy + radius * Math.sin(a * step));
  }
  const turned = await angle(page);
  expect(Math.abs(turn(stopped, turned) - 40)).toBeLessThan(6);
  await page.mouse.up();
  await expect.poll(async () => Math.abs(turn(stopped, await angle(page)))).toBeGreaterThan(1);
});

test("the page still scrolls vertically with a finger on the disc", async ({
  page,
  browserName,
  context,
}, testInfo) => {
  test.skip(browserName !== "chromium", "Touch input is driven through Chromium's protocol");
  test.skip(testInfo.project.use.hasTouch !== true, "Touch screens only");
  await page.goto(ITEM_PATH);
  const box = await disc(page).boundingBox();
  if (box === null) throw new Error("The disc has no box");
  const x = box.x + box.width * 0.9;
  const y = box.y + box.height * 0.5;
  const before = await page.evaluate(() => window.scrollY);
  const client = await context.newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  for (let step = 1; step <= 5; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: y - step * 30 }],
    });
    await page.waitForTimeout(20);
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 20);
});

test("an empty search shows the tangled tape and its reset opens the full catalogue", async ({
  page,
}) => {
  await page.goto(EMPTY_PATH);
  const empty = page.locator(".empty");
  await expect(empty.getByRole("heading", { level: 2, name: "Ничего не найдено" })).toBeVisible();
  await expect(empty.getByText("Измените запрос или сбросьте фильтры.")).toBeVisible();
  const drawing = empty.locator("svg.tangle-drawing");
  await expect(drawing).toBeVisible();
  await expect(drawing).toHaveAttribute("aria-hidden", "true");
  const reset = empty.getByRole("link", { name: "Сбросить" });
  await expect(reset).toBeVisible();
  await expect(reset).toHaveAttribute("href", "/catalog");
  const box = await reset.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  const started = Date.now();
  await reset.click();
  await page.waitForTimeout(120);
  expect(page.url()).toContain("q=");
  const winding = await empty.locator(".tangle .coil").evaluate((node) => {
    const style = (node as SVGElement | HTMLElement).style.transform;
    return style;
  });
  expect(winding).not.toBe("rotate(0deg)");
  expect(winding).not.toBe("");
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.locator(".empty")).toHaveCount(0);
  const elapsed = Date.now() - started;
  expect(elapsed).toBeLessThan(1500);
  await expect(page.locator(".catalog-results .patch .block").first()).toBeVisible();
  const status = await page.getByRole("status").filter({ hasText: "Найдено ·" }).textContent();
  expect(status).not.toBe("Найдено · 0");
});

test("the reset of a scrolled empty search does not throw the screen to the top", async ({
  page,
}) => {
  await page.setViewportSize({ width: page.viewportSize()?.width ?? 1280, height: 600 });
  await page.goto(EMPTY_PATH);
  const reset = page.locator(".empty").getByRole("link", { name: "Сбросить" });
  await expect(reset).toBeVisible();
  const before = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const seen = window as Window & { lowest?: number };
    const watch = () => {
      seen.lowest = Math.min(seen.lowest ?? window.scrollY, window.scrollY);
      requestAnimationFrame(watch);
    };
    watch();
    return window.scrollY;
  });
  expect(before).toBeGreaterThan(0);
  await reset.click();
  await expect(page.locator(".empty")).toHaveCount(0);
  await page.waitForTimeout(700);
  const lowest = await page.evaluate(() => (window as Window & { lowest?: number }).lowest ?? 0);
  expect(lowest).toBeGreaterThanOrEqual(before - 1);
});

test("the empty state fits 320 px without sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(EMPTY_PATH);
  const empty = page.locator(".empty");
  await expect(empty.locator("svg.tangle-drawing")).toBeVisible();
  await expect(empty.getByRole("link", { name: "Сбросить" })).toBeVisible();
  const fit = await page.evaluate(() => {
    const drawing = document.querySelector(".empty .tangle-drawing");
    const link = document.querySelector(".empty .tangle-reset");
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      drawing: drawing?.getBoundingClientRect().toJSON(),
      link: link?.getBoundingClientRect().toJSON(),
    };
  });
  expect(fit.scrollWidth).toBeLessThanOrEqual(fit.clientWidth);
  expect(fit.drawing?.left).toBeGreaterThanOrEqual(0);
  expect(fit.drawing?.right).toBeLessThanOrEqual(320);
  expect(fit.link?.left).toBeGreaterThanOrEqual(0);
  expect(fit.link?.right).toBeLessThanOrEqual(320);
});

test("with reduced motion the reset opens the catalogue at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(EMPTY_PATH);
  const reset = page.locator(".empty").getByRole("link", { name: "Сбросить" });
  await expect(reset).toBeVisible();
  await page.waitForFunction(
    () => {
      const node = document.querySelector(".tangle .coil");
      return node instanceof SVGElement && node.style.transform !== "";
    },
    undefined,
    { polling: 10 },
  );
  const winding = await reset.evaluate((link: HTMLElement) => {
    const coil = document.querySelector(".tangle .coil");
    if (!(coil instanceof SVGElement)) throw new Error("No tangle coil");
    const before = coil.style.transform;
    const original = window.requestAnimationFrame;
    const native = original.bind(window);
    let scheduled = 0;
    window.requestAnimationFrame = (callback: FrameRequestCallback) => {
      scheduled += 1;
      return native(callback);
    };
    try {
      link.click();
    } finally {
      window.requestAnimationFrame = original;
    }
    return { scheduled, before, after: coil.style.transform };
  });
  expect(winding.scheduled, "reduced motion starts no winding frames").toBe(0);
  expect(winding.after, "reduced motion winds at once").not.toBe(winding.before);
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.locator(".empty")).toHaveCount(0);
  await expect(page.locator(".catalog-results .patch .block").first()).toBeVisible();
});

test("with reduced motion the released disc does not coast", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(ITEM_PATH);
  await dragDisc(page, 45, 6);
  const held = await angle(page);
  await page.mouse.up();
  await page.waitForTimeout(350);
  expect(Math.abs(turn(held, await angle(page)))).toBeLessThan(0.3);
});

test("ctrl-click opens the reset in a new tab as any link", async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "Desktop modifier click");
  await page.goto(EMPTY_PATH);
  const reset = page.locator(".empty").getByRole("link", { name: "Сбросить" });
  await expect(reset).toBeVisible();
  const opened = context.waitForEvent("page");
  await reset.click({ modifiers: ["Control"] });
  const tab = await opened;
  await tab.waitForLoadState("domcontentloaded");
  expect(new URL(tab.url()).pathname).toBe("/catalog");
  expect(page.url()).toContain("q=");
  await tab.close();
});
