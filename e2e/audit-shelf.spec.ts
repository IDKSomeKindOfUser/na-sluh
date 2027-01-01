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

interface SavedFilterValues {
  query?: string;
  topic?: string;
  kind?: Kind;
  sitting?: Sitting;
}

interface SavedFieldValues {
  query?: string;
  topic?: string;
  kind?: string;
  sitting?: string;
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

async function storedShelf(page: Page): Promise<Shelf> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY);
  return parseShelf(raw);
}

async function storedLinks(page: Page): Promise<OwnLink[]> {
  return (await storedShelf(page)).links;
}

async function ownLinksOnPage(page: Page): Promise<OwnLink[]> {
  return page.locator(".shelf-list .shelf-link").evaluateAll((nodes) =>
    nodes.map((node) => ({
      url: node.getAttribute("href") ?? "",
      title: node.textContent?.trim() ?? "",
    })),
  );
}

async function expectOwnLinks(page: Page, expected: OwnLink[]) {
  await expect.poll(() => ownLinksOnPage(page)).toEqual(expected);
}

function savedFilters(page: Page) {
  return {
    search: page.getByLabel("Поиск", { exact: true }),
    topic: page.getByRole("combobox", { name: "Тема" }),
    kind: page.getByRole("combobox", { name: "Формат" }),
    sitting: page.getByRole("combobox", { name: "Длительность" }),
    reset: page
      .getByRole("button", { name: "Сбросить фильтры", exact: true })
      .or(page.getByRole("link", { name: "Сбросить фильтры", exact: true })),
  };
}

async function openFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Фильтры/ });
  // The saved page draws the button only after the marks are read: wait for it on a phone.
  if ((page.viewportSize()?.width ?? 0) <= 740) await expect(toggle).toBeVisible();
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

async function wantCards(page: Page): Promise<string[]> {
  return page
    .locator("main > .patch .block")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") ?? ""));
}

async function expectWantCards(page: Page, expected: TestRecord[]) {
  const cards = page.locator("main > .patch .block");
  await expect(cards).toHaveCount(expected.length);
  await expect
    .poll(() => wantCards(page))
    .toEqual(expected.map((record) => `/item/${record.slug}`));
}

async function expectFilterValues(page: Page, filters: SavedFieldValues) {
  await openFilters(page);
  const form = savedFilters(page);
  await expect(form.search).toHaveValue(filters.query ?? "");
  await expect(form.topic).toHaveValue(filters.topic ?? "");
  await expect(form.kind).toHaveValue(filters.kind ?? "");
  await expect(form.sitting).toHaveValue(filters.sitting ?? "");
}

async function expectParams(page: Page, expected: Record<string, string>) {
  await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual(expected);
}

async function describedTexts(locator: Locator): Promise<(string | null)[]> {
  return locator.evaluate((node) => {
    const ids = (node.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter((id) => id !== "");
    return ids.map((id) => document.getElementById(id)?.textContent?.trim() ?? null);
  });
}

async function expectAddressError(address: Locator, text: string) {
  await expect(address).toHaveAttribute("aria-invalid", "true");
  expect(await describedTexts(address)).toContain(text);
  await expect(address).toBeFocused();
}

test("removing an own link offers undo that restores it in place and survives reload", async ({
  page,
}) => {
  const first: OwnLink = { url: "https://example.org/first", title: "Первая ссылка" };
  const second: OwnLink = { url: "https://example.org/second", title: "Вторая ссылка" };
  const third: OwnLink = { url: "https://example.org/third", title: "Третья ссылка" };
  const all = [first, second, third];
  await seedShelfOnce(page, {}, all);
  await page.goto("/saved");
  await expectOwnLinks(page, all);

  await page.getByRole("button", { name: `Убрать «${second.title}»`, exact: true }).click();
  const remaining = [first, third];
  await expectOwnLinks(page, remaining);
  await expect.poll(() => storedLinks(page)).toEqual(remaining);

  const status = page.getByRole("status").filter({ hasText: "Ссылка убрана" });
  await expect(status).toHaveCount(1);
  await expect(status).toBeVisible();
  const undo = page.getByRole("button", { name: "Вернуть" });
  await expect(undo).toBeVisible();

  await undo.click();
  await expectOwnLinks(page, all);
  await expect.poll(() => storedLinks(page)).toEqual(all);
  await expect(page.getByRole("status").filter({ hasText: "Ссылка убрана" })).toHaveCount(0);

  await page.reload();
  await expectOwnLinks(page, all);
  await expect.poll(() => storedLinks(page)).toEqual(all);
});

test("rejected addresses mark the field invalid, link the alert and take focus", async ({
  page,
}) => {
  await page.goto("/saved");
  const address = page.getByLabel("Адрес");
  const title = page.getByLabel("Название");
  const add = page.getByRole("button", { name: "Добавить", exact: true });
  const alert = page.getByRole("alert").filter({ hasText: /./ });
  const urlError = "Нужен адрес, начинающийся с http:// или https://";

  await address.fill("example.org/show");
  await add.click();
  await expect(alert).toHaveText(urlError);
  await expectAddressError(address, urlError);

  await address.fill("https://example.org/dup");
  await expect(address).not.toHaveAttribute("aria-invalid", "true");
  await title.fill("Первая ссылка");
  await add.click();
  await expect(page.getByRole("link", { name: "Первая ссылка", exact: true })).toBeVisible();
  await expect(alert).toHaveCount(0);

  await address.fill("https://example.org/dup");
  await title.fill("Другая ссылка");
  await add.click();
  await expect(alert).toHaveText("Такая ссылка уже есть");
  await expectAddressError(address, "Такая ссылка уже есть");

  await address.fill("https://example.org/other");
  await expect(address).not.toHaveAttribute("aria-invalid", "true");
});

test("address is a url field and inputs disable autocomplete", async ({ page }) => {
  const record = recordAt(0);
  await seedShelfOnce(page, { [record.slug]: "want" });
  await page.goto("/saved");

  const address = page.getByLabel("Адрес");
  const title = page.getByLabel("Название");
  const savedSearch = page.getByRole("searchbox", { name: "Поиск" });
  await expect(address).toHaveAttribute("type", "url");
  await expect(address).toHaveAttribute("autocomplete", "off");
  await expect(title).toHaveAttribute("autocomplete", "off");
  await expect(savedSearch).toHaveAttribute("autocomplete", "off");

  await page.goto("/catalog");
  const catalogSearch = page.getByRole("searchbox", { name: "Поиск" });
  await expect(catalogSearch).toHaveAttribute("autocomplete", "off");
});

test("file input has a visible hint about the exported JSON and points to it", async ({ page }) => {
  const hint = "Подходит файл .json, скачанный с этого сайта, до 1 МБ.";
  await page.goto("/saved");
  await expect(page.getByText(hint, { exact: true })).toBeVisible();

  const fileInput = page.getByLabel("Загрузить из файла");
  await expect(fileInput).toHaveCount(1);
  expect(await describedTexts(fileInput)).toContain(hint);
});

test("saved filters live in the address like catalogue filters", async ({ page }) => {
  const gameHour = pickRecord(
    (record) =>
      record.topicId === "games" && record.kind === "youtube" && record.sitting === "hour",
    "games youtube hour",
  );
  const gameShort = pickRecord(
    (record) =>
      record.topicId === "games" && record.kind === "youtube" && record.sitting === "short",
    "games youtube short",
  );
  const gameParts = pickRecord(
    (record) =>
      record.topicId === "games" && record.kind === "youtube" && record.sitting === "parts",
    "games youtube parts",
  );
  const filmPodcast = pickRecord(
    (record) => record.topicId === "film" && record.kind === "podcast" && record.sitting === "hour",
    "film podcast hour",
  );
  const ficBook = pickRecord(
    (record) =>
      record.topicId === "fic" && record.kind === "audiobook" && record.sitting === "short",
    "fic audiobook short",
  );
  const marked = [gameHour, gameShort, gameParts, filmPodcast, ficBook];
  const marks = Object.fromEntries(marked.map((record) => [record.slug, "want"])) as Record<
    string,
    Status
  >;
  await seedShelfOnce(page, marks);
  await page.goto("/saved");
  await expectWantCards(page, expectedSaved(marked));
  await expectParams(page, {});

  const filters = savedFilters(page);
  const historyBefore = await page.evaluate(() => history.length);

  await openFilters(page);
  await filters.topic.selectOption({ label: topicName(gameHour.topicId) });
  const topicValue = await filters.topic.inputValue();
  await expectWantCards(page, expectedSaved(marked, { topic: topicName(gameHour.topicId) }));
  await expectParams(page, { topic: topicValue });

  await filters.kind.selectOption({ label: KIND_LABELS.youtube });
  const kindValue = await filters.kind.inputValue();
  await expectWantCards(
    page,
    expectedSaved(marked, { topic: topicName(gameHour.topicId), kind: "youtube" }),
  );
  await expectParams(page, { topic: topicValue, kind: kindValue });

  await filters.sitting.selectOption({ label: SITTING_LABELS.hour });
  const sittingValue = await filters.sitting.inputValue();
  await expectWantCards(
    page,
    expectedSaved(marked, {
      topic: topicName(gameHour.topicId),
      kind: "youtube",
      sitting: "hour",
    }),
  );
  await expectParams(page, { topic: topicValue, kind: kindValue, sitting: sittingValue });

  const term = uniqueSearchTerm(gameHour, marked);
  await filters.search.fill(term);
  const selected = {
    query: term,
    topic: topicName(gameHour.topicId),
    kind: "youtube" as const,
    sitting: "hour" as const,
  };
  await expectWantCards(page, expectedSaved(marked, selected));
  await expectParams(page, { q: term, topic: topicValue, kind: kindValue, sitting: sittingValue });
  expect(await page.evaluate(() => history.length)).toBe(historyBefore);

  const filteredUrl = page.url();
  const filterValues = {
    query: term,
    topic: topicValue,
    kind: kindValue,
    sitting: sittingValue,
  };
  await page.reload();
  await expect(page).toHaveURL(filteredUrl);
  await expectFilterValues(page, filterValues);
  await expectWantCards(page, expectedSaved(marked, selected));
  await expectParams(page, { q: term, topic: topicValue, kind: kindValue, sitting: sittingValue });

  await page.locator("main > .patch .block").first().click();
  await expect(page).toHaveURL(`/item/${gameHour.slug}`);
  await page.goBack();
  await expect(page).toHaveURL(filteredUrl);
  await expectFilterValues(page, filterValues);
  await expectWantCards(page, expectedSaved(marked, selected));

  await filters.reset.click();
  await expectParams(page, {});
  await expect.poll(() => new URL(page.url()).pathname).toBe("/saved");
  await expectFilterValues(page, {});
  await expectWantCards(page, expectedSaved(marked));

  await page.goto(`/saved?q=${encodeURIComponent(term)}`);
  await expectParams(page, { q: term });
  await expectFilterValues(page, { query: term });
  await expectWantCards(page, expectedSaved(marked, { query: term }));
});
