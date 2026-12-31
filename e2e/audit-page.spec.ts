import { expect, type Locator, type Page, test } from "@playwright/test";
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
const itemPath = `/item/${coverRecord.entry.slug}`;

async function nextPaint(page: Page) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

/** Whether the element has a painted part inside the viewport. */
async function isOnScreen(locator: Locator): Promise<boolean> {
  return locator.evaluate((node) => {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const rect = node.getBoundingClientRect();
    const left = Math.max(rect.left, 0);
    const top = Math.max(rect.top, 0);
    const right = Math.min(rect.right, window.innerWidth);
    const bottom = Math.min(rect.bottom, window.innerHeight);
    if (right <= left || bottom <= top) return false;
    const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return hit === node || (hit !== null && node.contains(hit));
  });
}

test("pending catalogue keeps containers solid and dims only cover images", async ({ page }) => {
  await page.goto("/catalog");
  await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();

  await page.evaluate(async () => {
    const results = document.querySelector(".results");
    const catalog = document.querySelector(".catalog-results");
    results?.classList.add("is-pending");
    catalog?.classList.add("is-pending");
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const targets = [results, catalog].filter((element): element is Element => element !== null);
    await Promise.all(
      targets.flatMap((element) =>
        element.getAnimations().map((animation) => animation.finished.catch(() => {})),
      ),
    );
  });

  const containers = await page.evaluate(() => {
    const results = document.querySelector(".results.is-pending");
    const catalog = document.querySelector(".catalog-results.is-pending");
    return {
      results: results === null ? null : getComputedStyle(results).opacity,
      catalog: catalog === null ? null : getComputedStyle(catalog).opacity,
    };
  });
  expect.soft(containers.results, ".results opacity while pending").toBe("1");
  expect.soft(containers.catalog, ".catalog-results opacity while pending").toBe("1");

  const images = page.locator(".catalog-results.is-pending img");
  expect(await images.count()).toBeGreaterThan(0);
  await expect
    .poll(
      async () => {
        const opacities = await images.evaluateAll((nodes) =>
          nodes.map((node) => Number.parseFloat(getComputedStyle(node).opacity)),
        );
        return opacities.length > 0 && opacities.every((opacity) => opacity < 1);
      },
      { timeout: 3000 },
    )
    .toBe(true);
});

test("skip link is first on Tab, shows on focus and moves focus to main", async ({ page }) => {
  for (const path of ["/", "/catalog", "/saved", itemPath]) {
    await page.goto(path);
    const skip = page.getByRole("link", { name: "К содержимому", exact: true });
    await expect(skip, `${path}: skip link`).toHaveCount(1);
    expect(await isOnScreen(skip), `${path}: skip link before focus`).toBe(false);

    await page.keyboard.press("Tab");
    await expect(skip, `${path}: first Tab`).toBeFocused();
    await expect.poll(() => isOnScreen(skip)).toBe(true);

    await page.keyboard.press("Enter");
    const main = page.locator("main");
    await expect(main, `${path}: main id`).toHaveAttribute("id", "main");
    await expect(main, `${path}: focus after Enter`).toBeFocused();
  }
});

test("reduced motion turns off hover transforms", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const another = page.locator(".another");
  const art = page.locator("a.art");
  const key = page.locator('.key[aria-pressed="false"]').first();
  const block = page.locator(".block").first();
  await expect(another).toBeVisible();
  await expect(art).toBeVisible();
  await expect(key).toBeVisible();
  await expect(block).toBeVisible();

  const transforms: Record<string, string> = {};
  await another.hover();
  await nextPaint(page);
  transforms.another = await another
    .locator("svg")
    .evaluate((node) => getComputedStyle(node).transform);

  await art.hover();
  await nextPaint(page);
  transforms.art = await art
    .locator(".record")
    .evaluate((node) => getComputedStyle(node).transform);

  await key.hover();
  await nextPaint(page);
  transforms.key = await key.locator("svg").evaluate((node) => getComputedStyle(node).transform);

  await block.hover();
  await nextPaint(page);
  transforms.block = await block
    .locator(".thumb")
    .evaluate((node) => getComputedStyle(node).transform);

  expect(transforms).toEqual({ another: "none", art: "none", key: "none", block: "none" });
});

test("main covers have high fetch priority and lazy covers have low", async ({ page }) => {
  await page.goto("/");
  const homeCover = page.locator("main .feature .art img");
  await expect(homeCover).toBeVisible();
  const homePriority = await homeCover.getAttribute("fetchpriority");

  await page.goto(itemPath);
  const itemCover = page.locator("main .feature .art img");
  await expect(itemCover).toBeVisible();
  const itemPriority = await itemCover.getAttribute("fetchpriority");

  await page.goto("/catalog");
  const lazyCovers = page.locator(".catalog-results .patch .block img");
  await expect(lazyCovers.first()).toBeVisible();
  expect(await lazyCovers.count()).toBeGreaterThan(0);
  const lazyPriorities = await lazyCovers.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("fetchpriority")),
  );

  expect.soft(homePriority, "home main cover fetchpriority").toBe("high");
  expect.soft(itemPriority, "item main cover fetchpriority").toBe("high");
  expect.soft(lazyPriorities.length).toBeGreaterThan(0);
  expect
    .soft(
      lazyPriorities.every((value) => value === "low"),
      "lazy cover fetchpriority",
    )
    .toBe(true);
});

test("brand has no underline and the colour floods the toggle on hover", async ({ page }) => {
  await page.goto("/");
  const brand = page.locator(".brand");
  const toggle = page.locator(".toggle");
  await expect(brand).toBeVisible();
  await expect(toggle).toBeVisible();

  const brandBefore = await brand.evaluate((node) => getComputedStyle(node).textDecorationLine);
  await brand.hover();
  await nextPaint(page);
  const brandHover = await brand.evaluate((node) => getComputedStyle(node).textDecorationLine);

  // The colour comes in a growing circle that ends up covering the whole switch.
  const reach = () =>
    toggle.evaluate((node) => {
      const ink = node.querySelector(".ink");
      const clip = ink === null ? "" : getComputedStyle(ink).clipPath;
      return Number.parseFloat(/circle\(([\d.]+)px/.exec(clip)?.[1] ?? "0") / node.clientWidth;
    });
  expect.soft(await reach(), "no colour over the toggle before hover").toBe(0);
  await toggle.hover();
  await expect.poll(reach, "colour covers the toggle on hover").toBeGreaterThanOrEqual(0.5);

  expect.soft(brandBefore, "brand before hover").not.toBe("underline");
  expect.soft(brandHover, "brand on hover").not.toBe("underline");
});
