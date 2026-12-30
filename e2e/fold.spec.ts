import { expect, type Page, test } from "@playwright/test";
import addedLinks from "../data/added-links.json";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import { exportShelf, parseShelf, type Shelf, type Status } from "../src/marks/marks";
import { SHELF_KEY } from "../src/marks/store";

interface TestRecord {
  slug: string;
  title: string;
  author: string;
}

type OwnLink = { url: string; title: string };

declare global {
  interface Window {
    __foldGhostCapture?: { left: number; top: number; opacity: number };
  }
}

const addedByTitle = new Map<string, (typeof addedLinks.links)[number][]>();
for (const link of addedLinks.links) {
  const list = addedByTitle.get(link.entry);
  if (list) list.push(link);
  else addedByTitle.set(link.entry, [link]);
}

const prepared = prepareLegacy({ items: legacy, covers, linkFacts } as LegacyData);
const records: TestRecord[] = [];
for (const record of prepared) {
  const legacyId = record.entry.legacyId ?? "";
  const added = addedByTitle.get(legacyId) ?? [];
  if (record.entry.status !== "published" && added.length === 0) continue;
  records.push({
    slug: record.entry.slug,
    title: record.entry.title,
    author: record.entry.author,
  });
}

const SEED_MARKER = "__fold_seeded__";

async function seedStorageOnce(page: Page, values: Record<string, string>) {
  await page.addInitScript(
    ({ marker, entries }) => {
      if (localStorage.getItem(marker) !== null) return;
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
      localStorage.setItem(marker, "1");
    },
    { marker: SEED_MARKER, entries: values },
  );
}

function shelfWith(
  marks: Record<string, Status>,
  links: OwnLink[] = [],
  pending: Record<string, Status> = {},
): Shelf {
  return { marks, links, pending };
}

async function seedShelfOnce(page: Page, marks: Record<string, Status>, links: OwnLink[] = []) {
  await seedStorageOnce(page, { [SHELF_KEY]: exportShelf(shelfWith(marks, links)) });
}

async function storedShelf(page: Page): Promise<Shelf> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY);
  return parseShelf(raw);
}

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

function shelfForm(page: Page) {
  return {
    address: page.getByLabel("Адрес", { exact: true }),
    title: page.getByLabel("Название", { exact: true }),
    add: page.getByRole("button", { name: "Добавить", exact: true }),
  };
}

async function addOwnLink(page: Page, link: OwnLink) {
  const form = shelfForm(page);
  await form.address.fill(link.url);
  await form.title.fill(link.title);
  await form.add.click();
  await expect(page.getByRole("link", { name: link.title, exact: true })).toBeVisible();
}

function normalize(value: string): string {
  return value.toLowerCase().replaceAll("ё", "е");
}

function filterPair(): { keep: TestRecord; drop: TestRecord; query: string } {
  for (const keep of records) {
    for (const drop of records) {
      if (keep.slug === drop.slug) continue;
      const words = normalize(keep.title)
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length > 2);
      const dropText = normalize(`${drop.title} ${drop.author}`);
      const query = words.find((word) => !dropText.includes(word));
      if (query !== undefined) return { keep, drop, query };
    }
  }
  throw new Error("No pair of records with a unique word");
}

function matrixParts(value: string): number[] | null {
  if (value === "" || value === "none") return [1, 0, 0, 1, 0, 0];
  const matrix = /^matrix\(([^)]+)\)$/.exec(value);
  if (matrix !== null) {
    const parts = (matrix[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length === 6 && parts.every(Number.isFinite)) return parts;
  }
  const matrix3d = /^matrix3d\(([^)]+)\)$/.exec(value);
  if (matrix3d !== null) {
    const parts = (matrix3d[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length === 16 && parts.every(Number.isFinite)) {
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
}

const pageErrors = new WeakMap<Page, Error[]>();

test.beforeEach(async ({ page }) => {
  const errors: Error[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => {
    errors.push(error);
  });
  // The tests only talk to the local site; any external request is blocked.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    return local ? route.continue() : route.abort();
  });
});

test.afterEach(async ({ page }) => {
  const errors = (await page.consoleMessages())
    .filter((message) => message.type() === "error")
    .map((message) => message.text());
  expect(errors, "console errors").toEqual([]);
  expect(
    (pageErrors.get(page) ?? []).map((error) => error.message),
    "page errors",
  ).toEqual([]);
});

test("1. a shelf link removed and re-added through the form takes its wanted place without a loop", async ({
  page,
}) => {
  const a: OwnLink = { url: "https://example.org/fold-a", title: "Ссылка А" };
  const b: OwnLink = { url: "https://example.org/fold-b", title: "Ссылка Б" };
  await page.goto("/saved");
  await waitForHydration(page);
  await addOwnLink(page, a);
  await addOwnLink(page, b);

  await page.getByRole("button", { name: `Убрать «${a.title}»`, exact: true }).click();
  await expect(page.locator(".shelf-list > li").filter({ hasText: "Ссылка убрана." })).toHaveCount(
    1,
  );

  await addOwnLink(page, a);
  await expect.poll(async () => (await storedShelf(page)).links).toEqual([b, a]);
  await expect
    .poll(() =>
      page
        .locator(".shelf-list .shelf-link")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))),
    )
    .toEqual([b.url, a.url]);
  await expect(page.locator(".shelf-list .shelf-link")).toHaveCount(2);
  await page.waitForTimeout(250);
  await expect(page.locator(".shelf-list .shelf-link")).toHaveCount(2);
  await expect
    .poll(() =>
      page
        .locator(".shelf-list .shelf-link")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))),
    )
    .toEqual([b.url, a.url]);
});

test("3. closing filters turn inert at once and pass focus to #main, reopening clears inert", async ({
  page,
}) => {
  const want = records.slice(0, 12);
  const marks: Record<string, Status> = {};
  for (const record of want) marks[record.slug] = "want";
  await seedShelfOnce(page, marks);
  await page.goto("/saved");
  await waitForHydration(page);
  await expect(page.locator("main > .patch .block")).toHaveCount(want.length);
  const search = page.getByLabel("Поиск", { exact: true });
  await search.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await search.evaluate((node) => {
    if (node instanceof HTMLElement) node.focus({ preventScroll: true });
  });
  expect(await page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe("q");

  const result = await page.evaluate(
    async ({ key, closed, open }) => {
      const frame = () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        });
      const write = (value: string) => {
        localStorage.setItem(key, value);
        window.dispatchEvent(
          new StorageEvent("storage", { key, newValue: value, storageArea: localStorage }),
        );
      };
      const scrollBefore = window.scrollY;
      write(closed);
      await Promise.resolve();
      await frame();
      await frame();
      const closing = document.querySelector(".fold-branch");
      const input = document.querySelector<HTMLInputElement>('input[name="q"]');
      let inputTookFocus: boolean | null = null;
      if (input !== null) {
        input.focus();
        inputTookFocus = document.activeElement === input;
      }
      const closedState = {
        inert: closing instanceof HTMLElement ? closing.inert : null,
        hasInert: closing?.hasAttribute("inert") ?? false,
        activeId: document.activeElement instanceof HTMLElement ? document.activeElement.id : null,
        inputTookFocus,
        scrollDrift: Math.abs(window.scrollY - scrollBefore),
      };
      write(open);
      await Promise.resolve();
      await frame();
      await frame();
      const opened = document.querySelector(".fold-branch");
      const openState = {
        inert: opened instanceof HTMLElement ? opened.inert : null,
        hasInert: opened?.hasAttribute("inert") ?? false,
        activeId: document.activeElement instanceof HTMLElement ? document.activeElement.id : null,
      };
      return { closedState, openState };
    },
    {
      key: SHELF_KEY,
      closed: exportShelf(shelfWith({})),
      open: exportShelf(shelfWith(marks)),
    },
  );

  expect(result.closedState.hasInert, "closing filters are inert").toBe(true);
  expect(result.closedState.inert).toBe(true);
  expect(result.closedState.activeId, "focus leaves the filters for #main").toBe("main");
  expect(result.closedState.inputTookFocus, "an inert field cannot take focus").toBe(false);
  expect(result.closedState.scrollDrift, "focus does not scroll the page").toBeLessThanOrEqual(1);
  expect(result.openState.hasInert, "reopened filters are not inert").toBe(false);
  expect(result.openState.inert).toBe(false);
});

test("4. the ghost of a removed shelf link is inert and hidden before it is inserted", async ({
  page,
}) => {
  const a: OwnLink = { url: "https://example.org/fold-inert", title: "Ссылка для призрака" };
  const b: OwnLink = { url: "https://example.org/fold-keep", title: "Оставшаяся ссылка" };
  await seedShelfOnce(page, {}, [a, b]);
  await page.goto("/saved");
  await waitForHydration(page);
  await expect(page.locator(".shelf-list .shelf-link")).toHaveCount(2);

  const ghost = await page.evaluate(async (title) => {
    const button = [...document.querySelectorAll<HTMLButtonElement>(".shelf-list button")].find(
      (node) => node.getAttribute("aria-label") === `Убрать «${title}»`,
    );
    if (button === undefined) return null;
    button.click();
    await Promise.resolve();
    const element = document.querySelector<HTMLElement>(".shelf-ghost");
    if (element === null) return null;
    return {
      inert: element.inert,
      hasInert: element.hasAttribute("inert"),
      ariaHidden: element.getAttribute("aria-hidden"),
      links: element.querySelectorAll("a").length,
      buttons: element.querySelectorAll("button").length,
      focusedInside: element.contains(document.activeElement),
    };
  }, a.title);

  expect(ghost, "ghost exists while the row is removed").not.toBeNull();
  expect(ghost?.inert).toBe(true);
  expect(ghost?.hasInert).toBe(true);
  expect(ghost?.ariaHidden).toBe("true");
  expect(ghost?.links).toBe(1);
  expect(ghost?.buttons).toBe(1);
  expect(ghost?.focusedInside).toBe(false);
});

test("5. restoring a shelf link mid-remove starts from the moving ghost with a shorter return", async ({
  page,
}) => {
  const a: OwnLink = { url: "https://example.org/fold-undo", title: "Ссылка для возврата" };
  await seedShelfOnce(page, {}, [a]);
  await page.goto("/saved");
  await waitForHydration(page);
  await expect(page.locator(".shelf-list .shelf-link")).toHaveCount(1);

  await page.evaluate(() => {
    const button = [...document.querySelectorAll<HTMLButtonElement>(".shelf-list button")].find(
      (node) => (node.getAttribute("aria-label") ?? "").startsWith("Убрать"),
    );
    button?.click();
  });
  await page.waitForFunction(
    () => {
      const ghost = document.querySelector<HTMLElement>(".shelf-ghost");
      if (!(ghost instanceof HTMLElement)) return false;
      const parts = /^matrix\(([^)]+)\)$/.exec(getComputedStyle(ghost).transform);
      if (parts === null) return false;
      const values = (parts[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
      const tx = values[4] ?? 0;
      const width = ghost.offsetWidth;
      return width > 0 && tx < -width * 0.35 && tx > -width * 0.94;
    },
    undefined,
    { timeout: 1000 },
  );

  const result = await page.evaluate(async () => {
    const ghost = document.querySelector<HTMLElement>(".shelf-ghost");
    const undo = [...document.querySelectorAll<HTMLButtonElement>(".shelf-list button")].find(
      (node) => (node.getAttribute("aria-label") ?? "").startsWith("Вернуть"),
    );
    if (!(ghost instanceof HTMLElement) || undo === undefined) return null;
    const style = getComputedStyle(ghost);
    const parts = /^matrix\(([^)]+)\)$/.exec(style.transform);
    const values = (parts?.[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
    const tx = values[4] ?? 0;
    const opacity = Number.parseFloat(style.opacity);
    const width = ghost.offsetWidth;
    undo.click();
    // React renders the row in its own microtask, queued by the click.
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    const row = document.querySelector<HTMLElement>(".shelf-list .shelf-row:not(.shelf-ghost)");
    const animations = row instanceof HTMLElement ? row.getAnimations() : [];
    const effect = animations[0]?.effect;
    const frames = effect instanceof KeyframeEffect ? effect.getKeyframes() : [];
    const timing = effect?.getTiming();
    const first = frames[0];
    return {
      ghostTx: tx,
      ghostOpacity: opacity,
      ghostWidth: width,
      ghostGone: document.querySelector(".shelf-ghost") === null,
      firstTransform: typeof first?.transform === "string" ? first.transform : null,
      firstOpacity: first?.opacity === undefined ? null : Number(first.opacity),
      duration: typeof timing?.duration === "number" ? timing.duration : Number.NaN,
      animationCount: animations.length,
    };
  });

  expect(result, "ghost and undo button exist mid-remove").not.toBeNull();
  if (result === null) throw new Error("No mid-remove state");
  expect(result.ghostGone, "ghost is removed on undo").toBe(true);
  expect(result.animationCount).toBeGreaterThanOrEqual(1);
  const startParts = matrixParts(result.firstTransform ?? "none");
  expect(startParts, "first keyframe has a matrix transform").not.toBeNull();
  expect(Math.abs((startParts?.[4] ?? 0) - result.ghostTx)).toBeLessThanOrEqual(0.5);
  expect(result.firstOpacity ?? -1).toBeCloseTo(result.ghostOpacity, 2);
  expect(result.ghostTx).toBeLessThan(-result.ghostWidth * 0.35);
  const progress = Math.min(1, Math.abs(result.ghostTx) / Math.max(1, result.ghostWidth));
  const expected = Math.max(180, Math.round(480 * progress));
  expect(result.duration).toBeGreaterThanOrEqual(180);
  expect(result.duration).toBeLessThanOrEqual(480);
  expect(Math.abs(result.duration - expected)).toBeLessThanOrEqual(1);

  await expect
    .poll(() =>
      page.evaluate(() => {
        const row = document.querySelector<HTMLElement>(".shelf-list .shelf-row:not(.shelf-ghost)");
        return row instanceof HTMLElement ? row.getAnimations().length : -1;
      }),
    )
    .toBe(0);
  await expect(page.getByRole("link", { name: a.title, exact: true })).toBeVisible();
});

test("6. erasing a filter mid-ghost continues the returning card from the ghost and removes it", async ({
  page,
}) => {
  const { keep, drop, query } = filterPair();
  await seedShelfOnce(page, { [keep.slug]: "want", [drop.slug]: "want" });
  await page.goto("/saved");
  await waitForHydration(page);
  const grid = page.locator("main > .patch .block");
  await expect(grid).toHaveCount(2);

  const search = page.getByLabel("Поиск", { exact: true });
  await search.fill(query);
  await expect(grid).toHaveCount(1);
  await expect(page.locator(".saved-patch > .fold-ghost")).toHaveCount(1);
  await page.waitForFunction(
    (slug) => {
      const ghosts = [...document.querySelectorAll<HTMLElement>(".saved-patch > .fold-ghost")];
      const ghost = ghosts.find((node) => node.getAttribute("data-ghost-key") === slug);
      if (!(ghost instanceof HTMLElement)) return false;
      const opacity = Number.parseFloat(getComputedStyle(ghost).opacity);
      return opacity > 0.2 && opacity < 0.92;
    },
    drop.slug,
    { timeout: 1500 },
  );

  await page.evaluate((slug) => {
    const capture = (event: Event) => {
      if (!(event.target instanceof HTMLInputElement) || event.target.name !== "q") return;
      window.removeEventListener("input", capture, true);
      const ghosts = [...document.querySelectorAll<HTMLElement>(".saved-patch > .fold-ghost")];
      const ghost = ghosts.find((node) => node.getAttribute("data-ghost-key") === slug);
      if (!(ghost instanceof HTMLElement)) return;
      const rect = ghost.getBoundingClientRect();
      window.__foldGhostCapture = {
        left: rect.left,
        top: rect.top,
        opacity: Number.parseFloat(getComputedStyle(ghost).opacity),
      };
    };
    window.addEventListener("input", capture, true);
  }, drop.slug);

  await search.fill("");
  const result = await page.evaluate((slug) => {
    const capture = window.__foldGhostCapture;
    const card = [...document.querySelectorAll<HTMLElement>("main > .patch .block")].find(
      (node) => node.getAttribute("href") === `/item/${slug}`,
    );
    if (capture === undefined || !(card instanceof HTMLElement)) return null;
    const animations = card.getAnimations();
    let firstOpacity: number | null = null;
    let firstTransform = "none";
    for (const animation of animations) {
      if (!(animation.effect instanceof KeyframeEffect)) continue;
      const frames = animation.effect.getKeyframes();
      const first = frames[0];
      if (first === undefined) continue;
      const opacity = Number(first.opacity ?? 1);
      if (opacity !== 1) firstOpacity = opacity;
      if (typeof first.transform === "string" && first.transform !== "none") {
        firstTransform = first.transform;
      }
    }
    const style = getComputedStyle(card);
    const current = (() => {
      const matrix = /^matrix\(([^)]+)\)$/.exec(style.transform);
      if (matrix !== null) {
        const parts = (matrix[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
        if (parts.length === 6) return { x: parts[4] ?? 0, y: parts[5] ?? 0 };
      }
      return { x: 0, y: 0 };
    })();
    const rect = card.getBoundingClientRect();
    const naturalLeft = rect.left - current.x;
    const naturalTop = rect.top - current.y;
    let startX = 0;
    let startY = 0;
    const matrix = /^matrix\(([^)]+)\)$/.exec(firstTransform);
    const translate = /^translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\s*\)$/.exec(firstTransform);
    if (matrix !== null) {
      const parts = (matrix[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
      startX = parts[4] ?? 0;
      startY = parts[5] ?? 0;
    } else if (translate !== null) {
      startX = Number.parseFloat(translate[1] ?? "0");
      startY = Number.parseFloat(translate[2] ?? "0");
    }
    return {
      capture,
      firstOpacity,
      startLeft: naturalLeft + startX,
      startTop: naturalTop + startY,
      ghostCount: document.querySelectorAll(".fold-ghost").length,
      animationCount: animations.length,
    };
  }, drop.slug);

  expect(result, "returning card exists after erasing the filter").not.toBeNull();
  if (result === null) throw new Error("No returning card");
  expect(result.ghostCount, "ghost is removed in the same frame").toBe(0);
  expect(result.animationCount).toBeGreaterThanOrEqual(1);
  expect(result.firstOpacity ?? -1).toBeCloseTo(result.capture.opacity, 2);
  expect(Math.abs(result.startLeft - result.capture.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(result.startTop - result.capture.top)).toBeLessThanOrEqual(1);

  await expect
    .poll(() =>
      page.evaluate((slug) => {
        const card = [...document.querySelectorAll<HTMLElement>("main > .patch .block")].find(
          (node) => node.getAttribute("href") === `/item/${slug}`,
        );
        if (!(card instanceof HTMLElement)) return null;
        return { animations: card.getAnimations().length, opacity: getComputedStyle(card).opacity };
      }, drop.slug),
    )
    .toEqual({ animations: 0, opacity: "1" });
});
