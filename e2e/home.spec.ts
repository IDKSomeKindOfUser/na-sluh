import { expect, type Page, test } from "@playwright/test";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";

const activities = [
  ["train", "Тренировка", "Спорт"],
  ["cook", "Готовка", "Готовка"],
  ["clean", "Уборка", "Уборка"],
  ["work", "Работа за ПК", "За ПК"],
  ["sleep", "Перед сном", "На ночь"],
] as const;
const minutes = [20, 30, 45, 60, 90, 120];
const itemPath = /^\/item\/[^/?#]+$/;
// What the import writes to the database, by title. The choice itself is not reused here.
const records = new Map(
  prepareLegacy({ items: legacy, covers, linkFacts } as LegacyData)
    .filter((record) => record.entry.status === "published")
    .map((record) => [
      record.entry.title,
      { ...record.entry, link: record.links.find((link) => !link.hiddenAt) },
    ]),
);

function home(page: Page) {
  const heading = page.getByRole("heading", { level: 1 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  return {
    heading,
    record: heading.getByRole("link"),
    another: button("Другое"),
    pieces: button("Кусками"),
    time: page.getByRole("slider", { name: /времени|время|длительность/i }),
    activity: button,
    keys: page.getByRole("button").and(page.locator(".key")),
  };
}

async function expectChoice(page: Page, activity: string, time: number, pieces: boolean) {
  const ui = home(page);
  await expect(ui.activity(activity)).toHaveAttribute("aria-pressed", "true");
  await expect(ui.keys.and(page.getByRole("button", { pressed: true }))).toHaveCount(1);
  await expect(ui.time).toHaveValue(String(time));
  await expect(ui.pieces).toHaveAttribute("aria-pressed", String(pieces));
}

async function expectParams(page: Page, expected: Record<string, string>) {
  await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual(expected);
}

async function expectAction(page: Page) {
  const action = page
    .getByRole("link", { name: /^(Слушать|Открыть|Искать)/ })
    .and(page.locator(".action"));
  await expect(action).toBeVisible();
  await expect(action).toHaveAttribute("target", "_blank");
  await expect(action).toHaveAttribute("rel", /\bnoopener\b/);
  const record = records.get(await home(page).record.innerText());
  await expect(action).toHaveAttribute("href", record?.link?.url ?? "no such record");
  if (record?.link?.isSearch) {
    await expect(action).toContainText("Искать");
  } else if (record?.link?.sourceId === "youtube") {
    await expect(action).toContainText("Слушать на YouTube");
  } else {
    await expect(action).toContainText("Открыть на ");
  }
}

/** The record on the screen suits the activity, and the time if anything suits it. */
async function expectEligible(page: Page, activity: string, time: number, pieces: boolean) {
  const wanted = pieces || time === 5 ? "parts" : time < 2 ? "short" : "hour";
  const suitable = [...records.values()].filter((record) =>
    record.activities?.some((item) => item === activity),
  );
  const exact = suitable.filter((record) => record.sitting === wanted);
  const titles = (exact.length > 0 ? exact : suitable).map((record) => record.title);
  expect(titles).toContain(await home(page).record.innerText());
}

test.afterEach(async ({ page }) => {
  const errors = (await page.consoleMessages()).filter((message) => message.type() === "error");
  expect(errors.map((message) => message.text())).toEqual([]);
});

test("default recommendation, labelled controls and related records", async ({
  page,
  isMobile,
}) => {
  await page.goto("/");
  const ui = home(page);
  await expect(ui.heading).toHaveCount(1);
  await expect(ui.record).toHaveAttribute("href", itemPath);
  await expect(ui.record).toHaveAccessibleName(/\S/);
  await expectAction(page);
  await expect(ui.another).toBeVisible();
  await expect(ui.another).toHaveClass(/\banother\b/);
  await expect(page.getByRole("heading", { name: "Что делаете?" })).toBeVisible();
  await expect(ui.keys).toHaveCount(5);
  for (const [, desktop, phone] of activities) {
    await expect(ui.activity(isMobile ? phone : desktop)).toHaveAttribute(
      "aria-pressed",
      /^(true|false)$/,
    );
  }
  await expectChoice(page, "Готовка", 1, false);
  await expect(ui.time).toHaveAttribute("aria-valuetext", "30 минут");
  await expect(ui.time).toHaveAttribute("type", "range");
  await expect(ui.time).toHaveAttribute("min", "0");
  await expect(ui.time).toHaveAttribute("max", "5");
  await expect(ui.pieces).toHaveClass(/\btoggle\b/);
  await expect(page.getByRole("heading", { name: "Для готовки" })).toBeVisible();
  const blocks = page.getByRole("link").and(page.locator(".patch .block"));
  await expect(blocks.first()).toBeVisible();
  expect(await blocks.count()).toBeLessThanOrEqual(3);
  for (const block of await blocks.all()) {
    await expect(block).toHaveAttribute("href", itemPath);
    expect(await block.getAttribute("href")).not.toBe(await ui.record.getAttribute("href"));
  }
  await expect(page.getByRole("link", { name: "Весь каталог" })).toHaveAttribute(
    "href",
    "/catalog",
  );
  await expectParams(page, {});
});

test("activities, six times and pieces update the URL in place without scrolling", async ({
  page,
  isMobile,
}) => {
  await page.goto("/");
  const ui = home(page);
  await expectChoice(page, "Готовка", 1, false);
  const loads: string[] = [];
  page.on("load", () => loads.push(page.url()));
  // A choice with few records makes the page shorter than the screen, and the browser
  // then clamps the position itself. So scroll anew before each change.
  // Waits out the animations first: Playwright scrolls on its own when it retries
  // a click on a key that is still moving.
  const scroll = () =>
    page.evaluate(async () => {
      await Promise.all(
        document.getAnimations().map((animation) => animation.finished.catch(() => {})),
      );
      window.scrollTo(0, 40);
      return window.scrollY;
    });
  let before = await scroll();
  expect(before).toBeGreaterThan(0);
  const checkScroll = async () => {
    const state = await page.evaluate(() => ({
      y: window.scrollY,
      max: document.documentElement.scrollHeight - innerHeight,
    }));
    expect(state.y).toBe(Math.min(before, state.max));
    before = await scroll();
  };
  for (const [activity, desktop, phone] of activities) {
    const name = isMobile ? phone : desktop;
    await ui.activity(name).click();
    await expectChoice(page, name, 1, false);
    await expectEligible(page, activity, 1, false);
    await expectParams(page, activity === "cook" ? {} : { do: activity });
    await checkScroll();
  }
  await ui.pieces.click();
  await expectChoice(page, isMobile ? "На ночь" : "Перед сном", 1, true);
  await expectEligible(page, "sleep", 1, true);
  await expectParams(page, { do: "sleep", pieces: "1" });
  await checkScroll();
  for (const [index, time] of minutes.entries()) {
    await ui.time.press(index === 0 ? "Home" : "ArrowRight");
    await expectChoice(page, isMobile ? "На ночь" : "Перед сном", index, false);
    await expectEligible(page, "sleep", index, false);
    await expectParams(page, time === 30 ? { do: "sleep" } : { do: "sleep", time: String(time) });
    await checkScroll();
  }
  expect(loads).toEqual([]);
});

test("another record keeps focus, announces the title and sets pick without loading", async ({
  page,
}) => {
  await page.goto("/");
  const ui = home(page);
  const oldTitle = await ui.record.innerText();
  const loads: string[] = [];
  page.on("load", () => loads.push(page.url()));
  await ui.another.click();
  await expect(ui.heading).not.toHaveText(oldTitle);
  await expect(ui.another).toBeFocused();
  const title = await ui.record.innerText();
  await expect(
    page.locator('[aria-live="polite"], [role="status"]').filter({ hasText: title }).first(),
  ).toHaveText(title);
  await expect(page).toHaveTitle(`${title} — На слух`);
  const href = await ui.record.getAttribute("href");
  await expectParams(page, { pick: href?.slice("/item/".length) ?? "" });
  await expectChoice(page, "Готовка", 1, false);
  await expectAction(page);
  expect(loads).toEqual([]);
});

test("opening, reloading and returning from the catalogue restore the same choice", async ({
  page,
}) => {
  await page.goto("/");
  const ui = home(page);
  await ui.activity("Уборка").click();
  await ui.time.press("ArrowRight");
  await ui.pieces.click();
  await expectParams(page, { do: "clean", time: "45", pieces: "1" });
  const previous = await ui.record.innerText();
  await ui.another.click();
  await expect(ui.heading).not.toHaveText(previous);
  const title = await ui.record.innerText();
  const href = await ui.record.getAttribute("href");
  await expectParams(page, {
    do: "clean",
    time: "45",
    pieces: "1",
    pick: href?.slice("/item/".length) ?? "",
  });
  const url = page.url();
  const check = async () => {
    await expect(page).toHaveURL(url);
    await expect(ui.record).toHaveText(title);
    await expect(ui.record).toHaveAttribute("href", href ?? "");
    await expectChoice(page, "Уборка", 2, true);
  };
  await page.goto(url);
  await check();
  await page.reload();
  await check();
  await page.getByRole("link", { name: "Весь каталог" }).click();
  await expect(page).toHaveURL("/catalog");
  await page.goBack();
  await check();
});

test("invalid parameters show the default record and controls", async ({ page }) => {
  await page.goto("/");
  const ui = home(page);
  const title = await ui.record.innerText();
  const href = await ui.record.getAttribute("href");
  await page.goto("/?do=xyz&time=abc&pick=%3Cscript%3E");
  await expectChoice(page, "Готовка", 1, false);
  await expect(ui.time).toHaveAttribute("aria-valuetext", "30 минут");
  await expect(ui.record).toHaveText(title);
  await expect(ui.record).toHaveAttribute("href", href ?? "");
});

test("a pick that was never on the screen does not surface later", async ({ page }) => {
  await page.goto("/?do=clean");
  const ui = home(page);
  const first = await ui.record.innerText();
  const stranger = [...records.values()].find(
    (record) =>
      record.sitting === "short" &&
      record.activities?.includes("clean") &&
      !record.activities.includes("cook") &&
      record.title !== first,
  );
  expect(stranger).toBeDefined();
  await page.goto(`/?pick=${stranger?.slug}`);
  await expect(ui.record).not.toHaveText(stranger?.title ?? "");
  await ui.activity("Уборка").click();
  await expect(ui.record).toHaveText(first);
  await expectParams(page, { do: "clean" });
});

test("Tab goes through the page in the order it is seen", async ({ page, isMobile }) => {
  await page.goto("/");
  const ui = home(page);
  const keys = activities.map(([, desktop, phone]) => ui.activity(isMobile ? phone : desktop));
  const action = page
    .getByRole("link", { name: /^(Слушать|Открыть|Искать)/ })
    .and(page.locator(".action"));
  const record = [ui.record, action, ui.another];
  // On a phone the controls come first, and the switch stands to the right of the slider.
  const order = isMobile
    ? [...keys, ui.time, ui.pieces, ...record]
    : [...record, ...keys, ui.pieces, ui.time];
  let previous: { x: number; y: number; width: number; height: number } | null = null;
  for (const [index, target] of order.entries()) {
    if (index === 0) await target.focus();
    else await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    const box = await target.boundingBox();
    expect(box).not.toBeNull();
    if (previous && box) {
      // Each next one is lower, or to the right in the same row.
      const lower = box.y >= previous.y + previous.height / 2;
      const right = box.x >= previous.x + previous.width / 2;
      expect(lower || right, `step ${index}`).toBe(true);
    }
    previous = box;
  }
});

test("no horizontal overflow and phone targets are at least 44 by 44", async ({ page }) => {
  await page.goto("/");
  await expect(home(page).record).toBeVisible();
  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
    if (width > 375) continue;
    const targets = page.getByRole("button").or(home(page).time).or(page.locator("header a"));
    for (const target of await targets.all()) {
      const box = await target.boundingBox();
      const label = await target.evaluate((node) => node.outerHTML.slice(0, 100));
      expect(box?.width, label).toBeGreaterThanOrEqual(44);
      expect(box?.height, label).toBeGreaterThanOrEqual(44);
    }
  }
});

test("reduced motion changes the record without animation or view transitions", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const ui = home(page);
  const title = await ui.record.innerText();
  await page.evaluate(() => {
    const mark = () => {
      document.documentElement.dataset.motion = "started";
    };
    document.addEventListener("animationstart", mark, true);
    document.addEventListener("transitionrun", mark, true);
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (options) => {
      mark();
      return start(options);
    };
  });
  await ui.another.click();
  await expect(ui.heading).not.toHaveText(title);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(page.locator("html")).not.toHaveAttribute("data-motion", "started");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});
