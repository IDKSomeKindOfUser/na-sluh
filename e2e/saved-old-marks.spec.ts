import { expect, type Locator, type Page, test } from "@playwright/test";
import addedLinks from "../data/added-links.json";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import type { Kind, Sitting } from "../src/home/types";
import { exportShelf, type Shelf, type Status } from "../src/marks/marks";
import { SHELF_KEY } from "../src/marks/store";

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

function recordAt(index: number): TestRecord {
  const record = records[index];
  if (record === undefined) throw new Error(`Test data has no record at index ${index}`);
  return record;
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

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 2, name, exact: true });
}

function section(page: Page, name: string): Locator {
  return page.locator("section").filter({ has: heading(page, name) });
}

function wantedCards(page: Page): Locator {
  return page.locator("main > .patch .block");
}

function sectionCards(page: Page, name: string): Locator {
  return section(page, name).locator(".patch .block");
}

async function expectWantedCard(page: Page, record: TestRecord) {
  const cards = wantedCards(page);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toHaveAttribute("href", `/item/${record.slug}`);
  await expect(cards.first().locator("h3")).toHaveText(record.title);
}

async function expectSectionCard(page: Page, name: string, record: TestRecord) {
  const area = section(page, name);
  await expect(area).toHaveCount(1);
  await expect(heading(page, name)).toBeVisible();
  const cards = sectionCards(page, name);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toHaveAttribute("href", `/item/${record.slug}`);
  await expect(cards.first().locator("h3")).toHaveText(record.title);
  await expect(area.getByText(record.title, { exact: true })).toHaveCount(1);
}

async function top(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box?.y ?? 0;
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

test("old marks are shown in their own sections below wanted records in order", async ({
  page,
}) => {
  const want = recordAt(0);
  const on = recordAt(1);
  const done = recordAt(2);
  const no = recordAt(3);
  await seedShelfOnce(page, {
    [want.slug]: "want",
    [on.slug]: "on",
    [done.slug]: "done",
    [no.slug]: "no",
  });
  await page.goto("/saved");
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  await expectWantedCard(page, want);

  await expectSectionCard(page, "Слушаю", on);
  await expectSectionCard(page, "Дослушано", done);
  await expectSectionCard(page, "Не зашло", no);

  const positions = [
    await top(wantedCards(page).first()),
    await top(heading(page, "Слушаю")),
    await top(sectionCards(page, "Слушаю").first()),
    await top(heading(page, "Дослушано")),
    await top(sectionCards(page, "Дослушано").first()),
    await top(heading(page, "Не зашло")),
    await top(sectionCards(page, "Не зашло").first()),
  ];
  for (let index = 1; index < positions.length; index += 1) {
    expect(
      positions[index] ?? 0,
      `block ${index} should be below block ${index - 1}`,
    ).toBeGreaterThan(positions[index - 1] ?? 0);
  }
});

test("with only want marks the old sections are absent", async ({ page }) => {
  const want = recordAt(0);
  await seedShelfOnce(page, { [want.slug]: "want" });
  await page.goto("/saved");
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  await expectWantedCard(page, want);
  await expect(heading(page, "Слушаю")).toHaveCount(0);
  await expect(heading(page, "Не зашло")).toHaveCount(0);
});

test("with only on and no marks the empty state stays above both sections", async ({ page }) => {
  const on = recordAt(1);
  const no = recordAt(2);
  await seedShelfOnce(page, { [on.slug]: "on", [no.slug]: "no" });
  await page.goto("/saved");
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  const empty = page.getByText("Пока ничего не отложено", { exact: true });
  await expect(empty).toBeVisible();
  await expect(heading(page, "Дослушано")).toHaveCount(0);

  await expectSectionCard(page, "Слушаю", on);
  await expectSectionCard(page, "Не зашло", no);

  const emptyBox = await empty.boundingBox();
  expect(emptyBox).not.toBeNull();
  const emptyBottom = (emptyBox?.y ?? 0) + (emptyBox?.height ?? 0);
  expect(await top(heading(page, "Слушаю"))).toBeGreaterThanOrEqual(emptyBottom);
  expect(await top(heading(page, "Не зашло"))).toBeGreaterThanOrEqual(emptyBottom);
  expect(await top(sectionCards(page, "Слушаю").first())).toBeGreaterThanOrEqual(emptyBottom);
  expect(await top(sectionCards(page, "Не зашло").first())).toBeGreaterThanOrEqual(emptyBottom);
});

test("filters change wanted records only and keep the old sections", async ({ page }) => {
  const want = recordAt(0);
  const on = recordAt(1);
  const no = recordAt(2);
  await seedShelfOnce(page, {
    [want.slug]: "want",
    [on.slug]: "on",
    [no.slug]: "no",
  });
  await page.goto("/saved");
  await expectWantedCard(page, want);
  await expectSectionCard(page, "Слушаю", on);
  await expectSectionCard(page, "Не зашло", no);

  const search = page.getByLabel("Поиск", { exact: true });
  await expect(search).toBeVisible();
  await search.fill("щщщъ");
  await expect(page.getByRole("heading", { level: 2, name: "Ничего не найдено" })).toBeVisible();
  await expect(wantedCards(page)).toHaveCount(0);
  await expect(page.getByText(want.title, { exact: true })).toHaveCount(0);
  await expectSectionCard(page, "Слушаю", on);
  await expectSectionCard(page, "Не зашло", no);
});

test("old mark sections contain no buttons named after old statuses", async ({ page }) => {
  const want = recordAt(0);
  const on = recordAt(1);
  const done = recordAt(2);
  const no = recordAt(3);
  await seedShelfOnce(page, {
    [want.slug]: "want",
    [on.slug]: "on",
    [done.slug]: "done",
    [no.slug]: "no",
  });
  await page.goto("/saved");
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  await expectWantedCard(page, want);

  for (const name of ["Слушаю", "Дослушано", "Не зашло"]) {
    const area = section(page, name);
    await expect(area).toHaveCount(1);
    await expect(area.getByRole("button", { name: "Слушаю", exact: true })).toHaveCount(0);
    await expect(area.getByRole("button", { name: "Не зашло", exact: true })).toHaveCount(0);
  }
});
