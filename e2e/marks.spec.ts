import { expect, type Locator, type Page, test } from "@playwright/test";
import addedLinks from "../data/added-links.json";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { SITTING_LABELS } from "../src/catalog/filters";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import { KIND_LABELS } from "../src/home/format";
import type { Kind, Sitting } from "../src/home/types";
import { exportShelf, parseShelf, type Shelf, type Status } from "../src/marks/marks";
import { LEGACY_KEY, MIGRATED_KEY, SHELF_KEY } from "../src/marks/store";

interface TestRecord {
  legacyId: string;
  slug: string;
  title: string;
  author: string;
  kind: Kind;
  topicId: string;
  sitting: Sitting | null;
}

type OwnLink = { url: string; title: string };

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
    legacyId,
    slug: record.entry.slug,
    title: record.entry.title,
    author: record.entry.author,
    kind: record.entry.kind,
    topicId: record.entry.topicId,
    sitting: record.entry.sitting ?? null,
  });
}

const TOPIC_NAMES: Record<string, string> = {
  games: "Игры",
  film: "Кино",
  ai: "AI",
  sci: "Наука",
  hist: "История",
  biz: "Бизнес",
  fic: "Художка",
  detective: "Детективы",
  fantasy: "Фантастика и фэнтези",
  classic: "Классика",
  psychology: "Психология",
  health: "Здоровье",
  travel: "Путешествия",
  languages: "Языки",
  kids: "Детское",
};

function recordAt(index: number): TestRecord {
  const record = records[index];
  if (record === undefined) throw new Error(`Test data has no record at index ${index}`);
  return record;
}

function pickRecord(predicate: (record: TestRecord) => boolean, label: string): TestRecord {
  const record = records.find(predicate);
  if (record === undefined) throw new Error(`Test data has no record for ${label}`);
  return record;
}

function topicName(id: string): string {
  const name = TOPIC_NAMES[id];
  if (name === undefined) throw new Error(`Unknown topic id: ${id}`);
  return name;
}

function normalize(value: string): string {
  return value.toLowerCase().replaceAll("ё", "е");
}

function searchTerms(query: string): string[] {
  return normalize(query)
    .replace(/[^\p{L}\p{N}%_\\]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter((term) => term !== "")
    .slice(0, 8);
}

interface SavedFilterValues {
  query?: string;
  topic?: string;
  kind?: Kind;
  sitting?: Sitting;
}

function expectedSaved(marked: TestRecord[], filters: SavedFilterValues = {}): TestRecord[] {
  const terms = searchTerms(filters.query ?? "");
  return [...marked].reverse().filter((record) => {
    if (filters.topic !== undefined && topicName(record.topicId) !== filters.topic) return false;
    if (filters.kind !== undefined && record.kind !== filters.kind) return false;
    if (filters.sitting !== undefined && record.sitting !== filters.sitting) return false;
    const text = normalize(`${record.title} ${record.author}`);
    return terms.every((term) => text.includes(term));
  });
}

function uniqueSearchTerm(target: TestRecord, marked: TestRecord[]): string {
  const others = marked.filter((record) => record.slug !== target.slug);
  const terms = searchTerms(`${target.title} ${target.author}`);
  const term = terms.find(
    (word) =>
      word.length > 2 &&
      others.every((record) => !normalize(`${record.title} ${record.author}`).includes(word)),
  );
  if (term === undefined) throw new Error(`No unique search term for "${target.title}"`);
  return term;
}

const SEED_MARKER = "__e2e_seeded__";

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

async function seedLegacyOnce(page: Page, old: Record<string, string>) {
  await seedStorageOnce(page, { [LEGACY_KEY]: JSON.stringify(old) });
}

async function storedShelfRaw(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), SHELF_KEY);
}

async function storedMarks(page: Page): Promise<Record<string, string>> {
  const raw = await storedShelfRaw(page);
  return raw === null ? {} : { ...parseShelf(raw).marks };
}

function markButtons(page: Page) {
  return {
    postponed: page.getByRole("button", { name: /^(Отложить|Отложено)$/ }),
    done: page.getByRole("button", { name: "Дослушано", exact: true }),
  };
}

async function expectMarkState(page: Page, want: boolean, done: boolean) {
  const buttons = markButtons(page);
  await expect(buttons.postponed).toHaveCount(1);
  await expect(buttons.postponed).toHaveAttribute("aria-pressed", String(want));
  await expect(buttons.postponed).toHaveText(want ? "Отложено" : "Отложить");
  await expect(buttons.done).toHaveCount(1);
  await expect(buttons.done).toHaveAttribute("aria-pressed", String(done));
  await expect(buttons.done).toHaveText("Дослушано");
}

function cards(page: Page): Locator {
  return page.getByRole("link").and(page.locator(".patch .block"));
}

async function cardItems(page: Page): Promise<{ href: string | null; title: string }[]> {
  return cards(page).evaluateAll((nodes) =>
    nodes.map((node) => ({
      href: node.getAttribute("href"),
      title: node.querySelector("h3")?.textContent?.trim() ?? "",
    })),
  );
}

async function expectCards(page: Page, expected: TestRecord[]) {
  await expect(cards(page)).toHaveCount(expected.length);
  await expect
    .poll(() => cardItems(page))
    .toEqual(expected.map((record) => ({ href: `/item/${record.slug}`, title: record.title })));
}

function savedFilters(page: Page) {
  return {
    search: page.getByLabel("Поиск", { exact: true }),
    topic: page.getByRole("combobox", { name: "Тема" }),
    kind: page.getByRole("combobox", { name: "Формат" }),
    sitting: page.getByRole("combobox", { name: "Длительность" }),
    reset: page.getByRole("button", { name: "Сбросить фильтры", exact: true }),
  };
}

async function openFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Фильтры/ });
  if (!(await toggle.isVisible())) return;
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await expect
      .poll(async () => {
        if ((await toggle.getAttribute("aria-expanded")) === "true") return true;
        await toggle.click({ timeout: 1000 }).catch(() => {});
        return (await toggle.getAttribute("aria-expanded")) === "true";
      })
      .toBe(true);
  }
  const id = await toggle.getAttribute("aria-controls");
  if (id !== null) {
    await page
      .locator(`#${id}`)
      .evaluate((node) =>
        Promise.all(
          node.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
        ),
      );
  }
}

async function optionTexts(select: Locator): Promise<string[]> {
  return (await select.locator("option").allTextContents()).map((text) => text.trim());
}

/** Cards of the postponed grid only: the listened ones have their own section. */
async function expectWantCards(page: Page, expected: TestRecord[]) {
  const grid = page.locator("main > .patch .block");
  await expect(grid).toHaveCount(expected.length);
  await expect
    .poll(() => grid.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))))
    .toEqual(expected.map((record) => `/item/${record.slug}`));
}

async function expectSavedState(page: Page, marked: TestRecord[], filters: SavedFilterValues = {}) {
  const expected = expectedSaved(marked, filters);
  await expect(page.getByRole("status").filter({ hasText: "Найдено ·" })).toHaveText(
    `Найдено · ${expected.length}`,
  );
  await expectWantCards(page, expected);
}

async function expectMinTargets(locator: Locator) {
  for (const target of await locator.all()) {
    if (!(await target.isVisible())) continue;
    const html = await target.evaluate((node) => node.outerHTML.slice(0, 100));
    const box = await target.boundingBox();
    if (box !== null && box.width >= 44 && box.height >= 44) continue;
    const labelBox = await target.evaluate((node) => {
      if (!(node instanceof HTMLInputElement) || node.type !== "file") return null;
      const label = node.labels?.[0];
      if (label === undefined) return null;
      const rect = label.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    if (labelBox !== null && labelBox.width >= 44 && labelBox.height >= 44) continue;
    expect(box, html).not.toBeNull();
    expect(box?.width, html).toBeGreaterThanOrEqual(44);
    expect(box?.height, html).toBeGreaterThanOrEqual(44);
  }
}

test.beforeEach(async ({ page }) => {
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
  expect(errors).toEqual([]);
});

test("header shows the saved link on every page and marks it current on /saved", async ({
  page,
  isMobile,
}) => {
  const record = recordAt(0);
  const paths = ["/", "/catalog", `/item/${record.slug}`, "/saved"];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const link = page.locator("header").getByRole("link", { name: "Отложенное", exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/saved");
    if (!isMobile) {
      await expect(link).toContainText("Отложенное");
      await expect(link.getByText("Отложенное", { exact: true })).toBeVisible();
    }
    if (path === "/saved") {
      await expect(link).toHaveAttribute("aria-current", "page");
    }
  }
});

test("header saved link keeps its name and hides the text on screens up to 740px", async ({
  page,
}) => {
  await page.goto("/");
  const link = page.locator("header").getByRole("link", { name: "Отложенное", exact: true });
  const widths = new Map<number, number>();
  for (const width of [375, 740, 741, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(link).toHaveAccessibleName("Отложенное");
    const box = await link.boundingBox();
    expect(box, `saved link at ${width}px`).not.toBeNull();
    if (box === null) continue;
    widths.set(width, box.width);
    expect(box.height).toBeGreaterThanOrEqual(44);
    if (width <= 740) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.width, `icon only at ${width}px`).toBeLessThanOrEqual(72);
    }
  }
  const narrow = widths.get(375) ?? 0;
  expect(widths.get(741) ?? 0).toBeGreaterThan(narrow + 30);
  expect(widths.get(1440) ?? 0).toBeGreaterThan(narrow + 30);
});

test("record page has two mark buttons under the main action with a single status", async ({
  page,
}) => {
  const record = recordAt(0);
  await page.goto(`/item/${record.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: record.title })).toBeVisible();
  const action = page.getByRole("link").and(page.locator(".action"));
  await expect(action).toHaveCount(1);
  const buttons = markButtons(page);
  await expect(buttons.postponed).toBeVisible();
  await expect(buttons.done).toBeVisible();
  await expect(buttons.postponed).toHaveAttribute("type", "button");
  await expect(buttons.done).toHaveAttribute("type", "button");
  await expectMarkState(page, false, false);

  const actionBox = await action.boundingBox();
  expect(actionBox).not.toBeNull();
  for (const button of [buttons.postponed, buttons.done]) {
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.y ?? 0).toBeGreaterThanOrEqual((actionBox?.y ?? 0) + (actionBox?.height ?? 0) - 2);
  }

  await buttons.postponed.click();
  await expectMarkState(page, true, false);
  await expect.poll(async () => (await storedMarks(page))[record.slug]).toBe("want");

  await buttons.done.click();
  await expectMarkState(page, false, true);
  await expect.poll(async () => (await storedMarks(page))[record.slug]).toBe("done");

  await buttons.postponed.click();
  await expectMarkState(page, true, false);
  await expect.poll(async () => (await storedMarks(page))[record.slug]).toBe("want");

  await buttons.postponed.click();
  await expectMarkState(page, false, false);
  await expect.poll(async () => (await storedMarks(page))[record.slug]).toBeUndefined();

  await buttons.done.click();
  await expectMarkState(page, false, true);
  await buttons.done.click();
  await expectMarkState(page, false, false);
  await expect.poll(async () => (await storedMarks(page))[record.slug]).toBeUndefined();
});

test("marks survive a reload and /saved lists want newest first with done below", async ({
  page,
}) => {
  const first = recordAt(0);
  const second = recordAt(1);
  const third = recordAt(2);

  await page.goto(`/item/${first.slug}`);
  await expectMarkState(page, false, false);
  await markButtons(page).postponed.click();
  await expectMarkState(page, true, false);

  await page.goto(`/item/${second.slug}`);
  await expectMarkState(page, false, false);
  await markButtons(page).done.click();
  await expectMarkState(page, false, true);

  await page.goto(`/item/${third.slug}`);
  await expectMarkState(page, false, false);
  await markButtons(page).postponed.click();
  await expectMarkState(page, true, false);

  await page.reload();
  await expectMarkState(page, true, false);

  await page.goto(`/item/${second.slug}`);
  await page.reload();
  await expectMarkState(page, false, true);

  await page.goto("/saved");
  await expect(page).toHaveTitle("Отложенное — На слух");
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  await expectSavedState(page, [first, third]);
  await expectCards(page, [third, first, second]);
  await expect(page.getByRole("heading", { level: 2, name: "Дослушано" })).toBeVisible();

  await page.reload();
  await expect(page).toHaveTitle("Отложенное — На слух");
  await expectCards(page, [third, first, second]);
  await expect(page.getByRole("heading", { level: 2, name: "Дослушано" })).toBeVisible();
});

test("saved page without marks shows the empty message and the catalogue link without filters", async ({
  page,
}) => {
  await page.goto("/saved");
  await expect(page).toHaveTitle("Отложенное — На слух");
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  await expect(page.getByText("Пока ничего не отложено", { exact: true })).toBeVisible();
  const catalogue = page.getByRole("link", { name: "В каталог", exact: true });
  await expect(catalogue).toBeVisible();
  await expect(catalogue).toHaveAttribute("href", "/catalog");

  const filters = savedFilters(page);
  await expect(filters.search).toHaveCount(0);
  await expect(filters.topic).toHaveCount(0);
  await expect(filters.kind).toHaveCount(0);
  await expect(filters.sitting).toHaveCount(0);
  await expect(filters.reset).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Найдено ·" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Дослушано" })).toHaveCount(0);
});

test("saved page with only done marks keeps the empty want message and shows done below", async ({
  page,
}) => {
  const record = recordAt(0);
  await seedShelfOnce(page, { [record.slug]: "done" });
  await page.goto("/saved");
  await expect(page.getByText("Пока ничего не отложено", { exact: true })).toBeVisible();
  const catalogue = page.getByRole("link", { name: "В каталог", exact: true });
  await expect(catalogue).toBeVisible();
  await expect(catalogue).toHaveAttribute("href", "/catalog");
  await expect(savedFilters(page).search).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Дослушано" })).toBeVisible();
  await expectCards(page, [record]);
});

test("saved page shows filters with labels and options, lists want and done and hides on and no", async ({
  page,
}) => {
  const want = recordAt(0);
  const done = recordAt(1);
  const on = recordAt(2);
  const no = recordAt(3);
  await seedShelfOnce(page, {
    [want.slug]: "want",
    [done.slug]: "done",
    [on.slug]: "on",
    [no.slug]: "no",
  });
  await page.goto("/saved");
  await expectSavedState(page, [want]);

  const filters = savedFilters(page);
  await expect(filters.search).toBeVisible();
  await expect(filters.search).toHaveAttribute("type", "search");
  await openFilters(page);
  await expect(filters.topic).toBeVisible();
  await expect(filters.kind).toBeVisible();
  await expect(filters.sitting).toBeVisible();
  await expect(filters.reset).toBeVisible();
  await expect(filters.topic.locator("option").first()).toHaveText("Все темы");
  await expect(filters.kind.locator("option").first()).toHaveText("Все форматы");
  await expect(filters.sitting.locator("option").first()).toHaveText("Любая");
  expect((await optionTexts(filters.kind)).slice(1).sort()).toEqual(
    Object.values(KIND_LABELS).sort(),
  );
  expect(await optionTexts(filters.sitting)).toEqual([
    "Любая",
    SITTING_LABELS.short,
    SITTING_LABELS.hour,
    SITTING_LABELS.parts,
  ]);

  await expectCards(page, [want, on, done, no]);
  const doneHeading = page.getByRole("heading", { level: 2, name: "Дослушано" });
  await expect(doneHeading).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Слушаю" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Не зашло" })).toBeVisible();
  const wantBox = await cards(page).first().boundingBox();
  const doneBox = await doneHeading.boundingBox();
  const doneCardBox = await cards(page).nth(2).boundingBox();
  expect(wantBox?.y ?? 0).toBeLessThan(doneBox?.y ?? 0);
  expect(doneBox?.y ?? 0).toBeLessThan(doneCardBox?.y ?? 0);
});

test("saved filters filter want records, reset, show empty result and search by text", async ({
  page,
}) => {
  const gameHour = pickRecord(
    (r) => r.topicId === "games" && r.kind === "youtube" && r.sitting === "hour",
    "games youtube hour",
  );
  const gameShort = pickRecord(
    (r) => r.topicId === "games" && r.kind === "youtube" && r.sitting === "short",
    "games youtube short",
  );
  const gameParts = pickRecord(
    (r) => r.topicId === "games" && r.kind === "youtube" && r.sitting === "parts",
    "games youtube parts",
  );
  const filmPodcast = pickRecord(
    (r) => r.topicId === "film" && r.kind === "podcast" && r.sitting === "hour",
    "film podcast hour",
  );
  const ficBook = pickRecord(
    (r) => r.topicId === "fic" && r.kind === "audiobook" && r.sitting === "short",
    "fic audiobook short",
  );
  const marked = [gameHour, gameShort, gameParts, filmPodcast, ficBook];
  const marks = Object.fromEntries(marked.map((record) => [record.slug, "want"])) as Record<
    string,
    Status
  >;
  await seedShelfOnce(page, marks);
  await page.goto("/saved");
  await expectSavedState(page, marked);
  await expect(page.getByRole("heading", { level: 2, name: "Дослушано" })).toHaveCount(0);

  const filters = savedFilters(page);
  await openFilters(page);
  await filters.topic.selectOption({ label: topicName(gameHour.topicId) });
  await expectSavedState(page, marked, { topic: topicName(gameHour.topicId) });

  await filters.kind.selectOption({ label: KIND_LABELS.podcast });
  await expectSavedState(page, marked, {
    topic: topicName(gameHour.topicId),
    kind: "podcast",
  });
  await expect(page.getByText("Ничего не найдено", { exact: true })).toBeVisible();
  await expect(page.getByText("Измените запрос или сбросьте фильтры.")).toBeVisible();

  await filters.reset.click();
  await expectSavedState(page, marked);
  await expect(filters.search).toHaveValue("");
  await expect(filters.topic).toHaveValue("");
  await expect(filters.kind).toHaveValue("");
  await expect(filters.sitting).toHaveValue("");
  await expect(page.getByText("Ничего не найдено", { exact: true })).toHaveCount(0);

  await filters.topic.selectOption({ label: topicName(filmPodcast.topicId) });
  await expectSavedState(page, marked, { topic: topicName(filmPodcast.topicId) });

  await filters.reset.click();
  await filters.kind.selectOption({ label: KIND_LABELS.audiobook });
  await expectSavedState(page, marked, { kind: "audiobook" });

  await filters.reset.click();
  await filters.sitting.selectOption({ label: SITTING_LABELS.parts });
  await expectSavedState(page, marked, { sitting: "parts" });

  await filters.reset.click();
  const term = uniqueSearchTerm(ficBook, marked);
  await filters.search.fill(term);
  await expectSavedState(page, marked, { query: term });

  await filters.search.fill("щщщъ");
  await expectSavedState(page, marked, { query: "щщщъ" });
  await expect(page.getByText("Ничего не найдено", { exact: true })).toBeVisible();
  await expect(page.getByText("Измените запрос или сбросьте фильтры.")).toBeVisible();

  await filters.reset.click();
  await expectSavedState(page, marked);
});

test("legacy marks move into the shelf once and on/no stay in storage but not on screen", async ({
  page,
}) => {
  const want = recordAt(0);
  const done = recordAt(1);
  const on = recordAt(2);
  const no = recordAt(3);
  const old = {
    [want.title]: "want",
    [done.title]: "done",
    [on.title]: "on",
    [no.title]: "no",
  };
  const oldText = JSON.stringify(old);
  await seedLegacyOnce(page, old);
  await page.goto("/saved");
  await expect
    .poll(() => storedMarks(page))
    .toEqual({
      [want.slug]: "want",
      [done.slug]: "done",
      [on.slug]: "on",
      [no.slug]: "no",
    });
  expect(await page.evaluate((key) => localStorage.getItem(key), LEGACY_KEY)).toBe(oldText);
  expect(await page.evaluate((key) => localStorage.getItem(key), MIGRATED_KEY)).not.toBeNull();
  await expectCards(page, [want, on, done, no]);
  await expect(page.getByRole("heading", { level: 2, name: "Дослушано" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Слушаю" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Не зашло" })).toBeVisible();

  await page.goto(`/item/${want.slug}`);
  await expectMarkState(page, true, false);
  await page.goto(`/item/${done.slug}`);
  await expectMarkState(page, false, true);
  await page.goto(`/item/${on.slug}`);
  await expectMarkState(page, false, false);
  await page.goto(`/item/${no.slug}`);
  await expectMarkState(page, false, false);
});

test("a removed migrated mark does not come back after reload", async ({ page }) => {
  const record = recordAt(0);
  const old = { [record.title]: "want" };
  const oldText = JSON.stringify(old);
  await seedLegacyOnce(page, old);
  await page.goto(`/item/${record.slug}`);
  await expectMarkState(page, true, false);
  await markButtons(page).postponed.click();
  await expectMarkState(page, false, false);
  await expect.poll(async () => (await storedMarks(page))[record.slug]).toBeUndefined();

  await page.reload();
  await expectMarkState(page, false, false);
  expect(await page.evaluate((key) => localStorage.getItem(key), LEGACY_KEY)).toBe(oldText);
  expect(await page.evaluate((key) => localStorage.getItem(key), MIGRATED_KEY)).not.toBeNull();
  expect(Object.hasOwn(await storedMarks(page), record.slug)).toBe(false);

  await page.goto("/saved");
  await expect(page.getByText("Пока ничего не отложено", { exact: true })).toBeVisible();
});

test("localStorage.setItem throwing shows the alert on the record page", async ({ page }) => {
  const record = recordAt(0);
  await page.addInitScript(
    ({ key }) => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function setItem(this: Storage, name: string, value: string) {
        if (name === key) throw new DOMException("Quota exceeded", "QuotaExceededError");
        return original.call(this, name, value);
      };
    },
    { key: SHELF_KEY },
  );
  await page.goto(`/item/${record.slug}`);
  await expectMarkState(page, false, false);
  await markButtons(page).postponed.click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveText(
    "Браузер не даёт сохранять отметки. Они пропадут после закрытия вкладки.",
  );
  await expectMarkState(page, true, false);
});

test("saved page shows nothing about emptiness before storage is read", async ({ page }) => {
  const response = await page.request.get("/saved");
  expect(response.ok()).toBe(true);
  const html = await response.text();
  expect(html).toContain("Отложенное");
  for (const text of ["Пока ничего не отложено", "Ничего не найдено", "Найдено · 0"]) {
    expect(html).not.toContain(text);
  }
});

test("saved page has no horizontal scroll at 375 and phone controls meet the minimum size", async ({
  page,
}) => {
  const want = recordAt(0);
  const done = recordAt(1);
  const longRecord =
    [...records]
      .filter((record) => record.slug !== done.slug)
      .sort((a, b) => b.title.length - a.title.length)[0] ?? want;
  await seedShelfOnce(page, {
    [longRecord.slug]: "want",
    [done.slug]: "done",
  });
  await page.goto("/saved");
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  await expectCards(page, [longRecord, done]);

  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, `saved ${width}px`).toBeLessThanOrEqual(0);
  }

  await page.setViewportSize({ width: 375, height: 812 });
  await expectMinTargets(
    page.locator('button, select, input:not([type="file"]), header a').filter({ visible: true }),
  );

  await page.goto(`/item/${want.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: want.title })).toBeVisible();
  await expectMarkState(page, false, false);
  await expectMinTargets(
    page.locator('button, select, input:not([type="file"]), header a').filter({ visible: true }),
  );
});
