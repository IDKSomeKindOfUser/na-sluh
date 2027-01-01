import { expect, type Locator, type Page, test } from "@playwright/test";
import addedLinks from "../data/added-links.json";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import shows from "../data/podcast-shows.json";
import { PAGE_SIZE, QUERY_LIMIT, SITTING_LABELS } from "../src/catalog/filters";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import type { PodcastShow } from "../src/catalog/shows";
import { KIND_LABELS } from "../src/home/format";
import { ACTIVITIES } from "../src/home/recommend";
import type { Activity, Kind, Sitting } from "../src/home/types";

interface ExpectedLink {
  url: string;
  isSearch: boolean;
  position: number;
}

interface CatalogRecord {
  order: number;
  legacyId: string;
  slug: string;
  title: string;
  author: string;
  kind: Kind;
  topicId: string;
  activities: Activity[];
  sitting: Sitting | null;
  cover: string | null;
  addedOn: string | null;
  links: ExpectedLink[];
}

interface ExpectedFilters {
  q?: string;
  topic?: string;
  kind?: Kind;
  sitting?: Sitting;
  page?: number;
}

type AddedLink = (typeof addedLinks.links)[number];

const addedByTitle = new Map<string, AddedLink[]>();
for (const link of addedLinks.links) {
  const list = addedByTitle.get(link.entry);
  if (list) list.push(link);
  else addedByTitle.set(link.entry, [link]);
}

const prepared = prepareLegacy({ items: legacy, covers, linkFacts } as LegacyData);
const published: CatalogRecord[] = [];
for (const [order, record] of prepared.entries()) {
  const legacyId = record.entry.legacyId ?? "";
  const added = addedByTitle.get(legacyId) ?? [];
  if (record.entry.status !== "published" && added.length === 0) continue;

  const visibleLegacy = record.links.filter((link) => link.hiddenAt === null);
  const lastLegacyPosition = Math.max(-1, ...record.links.map((link) => link.position ?? 0));
  const links = [
    ...visibleLegacy.map((link) => ({
      url: link.url,
      isSearch: link.isSearch ?? false,
      position: link.position ?? 0,
    })),
    ...added.map((link, index) => ({
      url: link.url,
      isSearch: false,
      position: lastLegacyPosition + index + 1,
    })),
  ].sort((a, b) => a.position - b.position);

  published.push({
    order,
    legacyId,
    slug: record.entry.slug,
    title: record.entry.title,
    author: record.entry.author,
    kind: record.entry.kind,
    topicId: record.entry.topicId,
    activities: record.entry.activities,
    sitting: record.entry.sitting ?? null,
    cover: record.entry.cover ?? null,
    addedOn: record.entry.addedOn ?? null,
    links,
  });
}

for (const [index, show] of (shows as PodcastShow[]).entries()) {
  published.push({
    order: prepared.length + index,
    legacyId: "",
    slug: show.slug,
    title: show.title,
    author: show.author,
    kind: "podcast",
    topicId: show.topicId,
    activities: show.activities,
    sitting: show.sitting,
    cover: null,
    addedOn: null,
    links: [{ url: show.link, isSearch: false, position: 0 }],
  });
}

// Same order as the catalogue: covers first, then newer, then import order.
const records = [...published].sort((a, b) => {
  const aCover = a.cover === null ? 1 : 0;
  const bCover = b.cover === null ? 1 : 0;
  if (aCover !== bCover) return aCover - bCover;
  if (a.addedOn !== b.addedOn) {
    if (a.addedOn === null) return 1;
    if (b.addedOn === null) return -1;
    return a.addedOn < b.addedOn ? 1 : -1;
  }
  return a.order - b.order;
});

const recordBySlug = new Map(records.map((record) => [record.slug, record]));

function recordFor(slug: string): CatalogRecord {
  const record = recordBySlug.get(slug);
  if (!record) throw new Error(`Unknown test record: ${slug}`);
  return record;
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

function expectedCatalog(filters: ExpectedFilters = {}) {
  const terms = searchTerms(filters.q ?? "");
  const matched = records.filter((record) => {
    if (filters.topic !== undefined && record.topicId !== filters.topic) return false;
    if (filters.kind !== undefined && record.kind !== filters.kind) return false;
    if (filters.sitting !== undefined && record.sitting !== filters.sitting) return false;
    const text = normalize(`${record.title} ${record.author}`);
    return terms.every((term) => text.includes(term));
  });
  const total = matched.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, filters.page ?? 1), pages);
  return {
    total,
    pages,
    page,
    entries: matched.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
  };
}

function expectedParams(filters: ExpectedFilters): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.q !== undefined && filters.q !== "") params.q = filters.q;
  if (filters.topic !== undefined) params.topic = filters.topic;
  if (filters.kind !== undefined) params.kind = filters.kind;
  if (filters.sitting !== undefined) params.sitting = filters.sitting;
  if (filters.page !== undefined && filters.page > 1) params.page = String(filters.page);
  return params;
}

function catalogHref(filters: ExpectedFilters): string {
  const query = new URLSearchParams(expectedParams(filters)).toString();
  return query === "" ? "/catalog" : `/catalog?${query}`;
}

function cards(page: Page): Locator {
  return page.getByRole("link").and(page.locator(".patch .block"));
}

function catalogForm(page: Page) {
  const form = page.getByRole("search");
  return {
    form,
    search: form.getByRole("searchbox", { name: "Поиск" }),
    topic: form.getByRole("combobox", { name: "Тема" }),
    kind: form.getByRole("combobox", { name: "Формат" }),
    sitting: form.getByRole("combobox", { name: "Сколько времени" }),
    reset: page.getByRole("link", { name: "Сбросить фильтры" }),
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

async function cardHrefs(page: Page): Promise<(string | null)[]> {
  return cards(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
}

async function expectParams(page: Page, expected: Record<string, string>) {
  await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual(expected);
}

async function expectCards(page: Page, expected: CatalogRecord[]) {
  const list = cards(page);
  await expect(list).toHaveCount(expected.length);
  // Polled: after a client-side navigation the previous page stays on screen for a moment.
  await expect
    .poll(() =>
      list.evaluateAll((nodes) =>
        nodes.map((node) => ({
          href: node.getAttribute("href"),
          title: node.querySelector("h3")?.textContent?.trim() ?? "",
        })),
      ),
    )
    .toEqual(expected.map((record) => ({ href: `/item/${record.slug}`, title: record.title })));
}

async function expectFilterValues(page: Page, filters: ExpectedFilters) {
  await openFilters(page);
  const form = catalogForm(page);
  await expect(form.search).toHaveValue(filters.q ?? "");
  await expect(form.topic).toHaveValue(filters.topic ?? "");
  await expect(form.kind).toHaveValue(filters.kind ?? "");
  await expect(form.sitting).toHaveValue(filters.sitting ?? "");
}

async function expectCatalogState(page: Page, filters: ExpectedFilters = {}) {
  const expected = expectedCatalog(filters);
  await expect(page.getByRole("status")).toHaveText(`Найдено · ${expected.total}`);
  await expectCards(page, expected.entries);
  await expectFilterValues(page, filters);
  await expectParams(page, expectedParams(filters));
}

const allowedConsoleErrors = new WeakMap<Page, RegExp[]>();

function allowConsoleError(page: Page, pattern: RegExp) {
  const patterns = allowedConsoleErrors.get(page) ?? [];
  patterns.push(pattern);
  allowedConsoleErrors.set(page, patterns);
}

async function expectMinSize(locator: Locator, minWidth: number, minHeight: number) {
  for (const target of await locator.all()) {
    const box = await target.boundingBox();
    const label = await target.evaluate((node) => node.outerHTML.slice(0, 100));
    expect(box, label).not.toBeNull();
    expect(box?.width, label).toBeGreaterThanOrEqual(minWidth);
    expect(box?.height, label).toBeGreaterThanOrEqual(minHeight);
  }
}

test.afterEach(async ({ page }) => {
  const allowed = allowedConsoleErrors.get(page) ?? [];
  const errors = (await page.consoleMessages())
    .filter((message) => message.type() === "error")
    .map((message) => message.text())
    .filter((text) => !allowed.some((pattern) => pattern.test(text)));
  expect(errors).toEqual([]);
});

test("catalogue list shows the published count, pages forward and back", async ({ page }) => {
  const all = expectedCatalog();
  expect(all.total).toBeGreaterThan(PAGE_SIZE);
  await page.goto("/catalog");
  await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();
  await expect(page).toHaveTitle("Каталог — На слух");
  const navLink = page.locator("header").getByRole("link", { name: "Каталог" });
  await expect(navLink).toHaveAttribute("aria-current", "page");

  const form = catalogForm(page);
  await expect(form.form).toBeVisible();
  await expect(form.search).toBeVisible();
  await openFilters(page);
  await expect(form.topic).toBeVisible();
  await expect(form.kind).toBeVisible();
  await expect(form.sitting).toBeVisible();
  await expect(form.topic.locator("option").first()).toHaveText("Все темы");
  await expect(form.kind.locator("option").first()).toHaveText("Все форматы");
  expect((await optionTexts(form.kind)).slice(1).sort()).toEqual(Object.values(KIND_LABELS).sort());
  expect(await optionTexts(form.sitting)).toEqual([
    "Любое",
    SITTING_LABELS.short,
    SITTING_LABELS.hour,
    SITTING_LABELS.parts,
  ]);
  await expect(form.reset).toHaveAttribute("href", "/catalog");

  const resultsHeading = page.locator("h2").filter({ hasText: "Результаты" });
  await expect(resultsHeading).toHaveCount(1);
  const resultsBox = await resultsHeading.boundingBox();
  expect(resultsBox === null || (resultsBox.width <= 1 && resultsBox.height <= 1)).toBe(true);

  await expectCatalogState(page);
  const firstHrefs = await cardHrefs(page);
  const pagination = page.getByRole("navigation", { name: "Страницы" });
  await expect(pagination).toBeVisible();
  await expect(pagination).toContainText(`Страница 1 из ${all.pages}`);
  await expect(pagination.getByRole("link", { name: "Назад", exact: true })).toHaveCount(0);
  const next = pagination.getByRole("link", { name: "Дальше", exact: true });
  await expect(next).toHaveAttribute("href", catalogHref({ page: 2 }));
  await next.click();
  await expectCatalogState(page, { page: 2 });
  const secondHrefs = await cardHrefs(page);
  expect(secondHrefs.some((href) => firstHrefs.includes(href))).toBe(false);
  await expect(pagination).toContainText(`Страница 2 из ${all.pages}`);
  const back = pagination.getByRole("link", { name: "Назад", exact: true });
  await expect(back).toHaveAttribute("href", "/catalog");
  await back.click();
  await expect(page).toHaveURL("/catalog");
  await expectCatalogState(page);
  expect(await cardHrefs(page)).toEqual(firstHrefs);

  await page.goto(catalogHref({ page: all.pages }));
  await expectCatalogState(page, { page: all.pages });
  await expect(pagination).toContainText(`Страница ${all.pages} из ${all.pages}`);
  await expect(pagination.getByRole("link", { name: "Дальше", exact: true })).toHaveCount(0);
  await expect(pagination.getByRole("link", { name: "Назад", exact: true })).toBeVisible();
});

test("filters replace the address, reset the page and open the same list in a new page", async ({
  page,
  context,
}) => {
  await page.goto(catalogHref({ page: 2 }));
  await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();
  const form = catalogForm(page);
  const historyBefore = await page.evaluate(() => history.length);
  const loads: string[] = [];
  page.on("load", () => loads.push(page.url()));

  await openFilters(page);
  await form.topic.selectOption("games");
  await expectCatalogState(page, { topic: "games" });
  await form.kind.selectOption("youtube");
  await expectCatalogState(page, { topic: "games", kind: "youtube" });

  await form.search.fill("прошел");
  const withYo = { q: "прошел", topic: "games", kind: "youtube" } as const;
  await expectCatalogState(page, withYo);
  await expectCards(page, expectedCatalog(withYo).entries);

  await form.search.fill("stopgame");
  const filters = { q: "stopgame", topic: "games", kind: "youtube" } as const;
  await expectCatalogState(page, filters);
  await expect(form.topic.locator("option:checked")).toHaveText("Игры");
  await expect(form.kind.locator("option:checked")).toHaveText(KIND_LABELS.youtube);
  expect(await page.evaluate(() => history.length)).toBe(historyBefore);
  expect(loads).toEqual([]);

  const url = page.url();
  const copy = await context.newPage();
  await copy.goto(url);
  await expectCatalogState(copy, filters);
  expect(
    (await copy.consoleMessages())
      .filter((message) => message.type() === "error")
      .map((message) => message.text()),
  ).toEqual([]);
  await copy.close();
});

test("browser back restores the filtered catalogue", async ({ page }) => {
  await page.goto("/catalog");
  const form = catalogForm(page);
  await openFilters(page);
  await form.topic.selectOption("games");
  await expectParams(page, expectedParams({ topic: "games" }));
  await form.kind.selectOption("youtube");
  await expectParams(page, expectedParams({ topic: "games", kind: "youtube" }));
  await form.sitting.selectOption("hour");
  await expectParams(page, expectedParams({ topic: "games", kind: "youtube", sitting: "hour" }));
  await form.search.fill("игр");

  const filters = { q: "игр", topic: "games", kind: "youtube", sitting: "hour" } as const;
  await expectCatalogState(page, filters);
  const filteredUrl = page.url();
  const before = await cardHrefs(page);
  expect(before.length).toBeGreaterThan(0);

  const targetHref = before[0] ?? "";
  await cards(page).first().click();
  await expect(page).toHaveURL(targetHref);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goBack();

  await expect(page).toHaveURL(filteredUrl);
  await expectCatalogState(page, filters);
  expect(await cardHrefs(page)).toEqual(before);
});

test("empty result offers a reset back to the full catalogue", async ({ page }) => {
  const query = "щщщъ";
  expect(expectedCatalog({ q: query }).total).toBe(0);
  await page.goto("/catalog");
  const form = catalogForm(page);
  await form.search.fill(query);
  const filters = { q: query } as const;
  await expectCatalogState(page, filters);
  await expect(page.getByRole("heading", { level: 2, name: "Ничего не найдено" })).toBeVisible();
  await expect(page.getByText("Измените запрос или сбросьте фильтры.")).toBeVisible();
  await expect(form.reset).toBeVisible();
  await expect(form.reset).toHaveAttribute("href", "/catalog");

  await form.reset.click();
  await expect(page).toHaveURL("/catalog");
  await expectCatalogState(page);
  await expect(page.getByRole("heading", { level: 2, name: "Ничего не найдено" })).toHaveCount(0);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("a filtered address renders the same list and form values", async ({ page }) => {
    const filters = { q: "игр", topic: "games", kind: "youtube", sitting: "hour" } as const;
    expect(expectedCatalog(filters).total).toBeGreaterThan(0);
    await page.goto(catalogHref(filters));
    await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();
    await expect(page).toHaveTitle("Каталог — На слух");
    await expectCatalogState(page, filters);
    await expect(page.getByRole("heading", { level: 2, name: "Ничего не найдено" })).toHaveCount(0);
  });
});

test("record page shows its activities, all visible links and three similar records", async ({
  page,
}) => {
  const record = recordFor("podkasty-kinopoiska");
  expect(record.links.length).toBeGreaterThanOrEqual(2);
  await page.goto(`/item/${record.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: record.title })).toBeVisible();
  await expect(page).toHaveTitle(`${record.title} — На слух`);

  const back = page.getByRole("link", { name: "Каталог" }).and(page.locator(".back"));
  await expect(back).toHaveCount(1);
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute("href", "/catalog");

  const mainText = await page.locator("main").innerText();
  expect(mainText).toContain("Когда слушать");
  for (const activity of record.activities) {
    const name = ACTIVITIES.find((item) => item.id === activity)?.name;
    expect(name).toBeDefined();
    expect(mainText).toContain(name ?? "");
  }

  const action = page.getByRole("link").and(page.locator(".action"));
  await expect(action).toHaveCount(1);
  await expect(action).toHaveAccessibleName(/^(Открыть|Слушать|Искать)/);
  await expect(action).toHaveAttribute("href", record.links[0]?.url ?? "");
  await expect(action).toHaveAttribute("target", "_blank");
  await expect(action).toHaveAttribute("rel", /\bnoopener\b/);

  const external = page.locator('a[target="_blank"]');
  await expect(external).toHaveCount(record.links.length);
  const hrefs = await external.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("href")),
  );
  expect([...hrefs].sort()).toEqual(record.links.map((link) => link.url).sort());

  await expect(page.getByRole("heading", { level: 2, name: "Похожее" })).toBeVisible();
  const similar = page.locator(".patch .block");
  await expect(similar).toHaveCount(3);
  const similarHrefs = await similar.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("href")),
  );
  for (const href of similarHrefs) {
    expect(href).toMatch(/^\/item\/[^/?#]+$/);
    expect(href).not.toBe(`/item/${record.slug}`);
    expect(recordBySlug.has(href?.slice("/item/".length) ?? "")).toBe(true);
  }
});

test("record without cover shows the placeholder on its page and card", async ({ page }) => {
  const record = recordFor("generativnye-neyroseti");
  expect(record.cover).toBeNull();
  await page.goto(`/item/${record.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: record.title })).toBeVisible();
  await expect(page.getByRole("img", { name: "Без обложки" }).first()).toBeVisible();
  const action = page.getByRole("link").and(page.locator(".action"));
  await expect(action).toHaveAttribute("href", record.links[0]?.url ?? "");
  if (record.links[0]?.isSearch) await expect(action).toHaveAccessibleName(/^Искать/);

  const filters = { q: record.title } as const;
  await page.goto(catalogHref(filters));
  await expectCatalogState(page, filters);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first().getByRole("img", { name: "Без обложки" })).toBeVisible();
});

test("unknown record returns 404 with a way back to the catalogue", async ({ page }) => {
  allowConsoleError(page, /404|Not Found/);
  const response = await page.goto("/item/net-takoy");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Такой записи нет" })).toBeVisible();
  const link = page.getByRole("link", { name: "В каталог" });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "/catalog");
});

test("no horizontal overflow and phone targets meet the minimum size", async ({ page }) => {
  const record = recordFor("podkasty-kinopoiska");
  await page.goto("/catalog");
  await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();
  await expect(cards(page).first()).toBeVisible();

  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, `catalog ${width}px`).toBeLessThanOrEqual(0);
    if (width > 375) continue;

    const targets = page.locator("button, input, select, header a").filter({ visible: true });
    await expectMinSize(targets, 44, 44);
    const pagination = page.getByRole("navigation", { name: "Страницы" });
    await expect(pagination).toBeVisible();
    await expectMinSize(pagination.getByRole("link"), 0, 44);
  }

  await page.goto(`/item/${record.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: record.title })).toBeVisible();
  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, `record ${width}px`).toBeLessThanOrEqual(0);
    if (width > 375) continue;

    const targets = page.locator("button, input, select, header a").filter({ visible: true });
    await expectMinSize(targets, 44, 44);
    const back = page.locator(".back");
    await expect(back).toHaveCount(1);
    await expectMinSize(back, 0, 44);
  }
});

test("an address with a zero byte is an unknown record, not a server error", async ({ page }) => {
  allowConsoleError(page, /404|Not Found/);
  const response = await page.goto("/item/%00");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Такой записи нет" })).toBeVisible();
});

test("search text is limited to what the address keeps", async ({ page }) => {
  await page.goto("/catalog");
  const { search } = catalogForm(page);
  await expect(search).toHaveAttribute("maxlength", String(QUERY_LIMIT));
});

test("an unknown topic in the address is ignored, like other bad values", async ({ page }) => {
  await page.goto("/catalog?topic=net-takoy-temy");
  await openFilters(page);
  await expect(catalogForm(page).topic).toHaveValue("");
  await expect(page.getByRole("status")).toHaveText(`Найдено · ${expectedCatalog().total}`);
});

test("focus moves to the content after a page change, not after a filter change", async ({
  page,
}) => {
  await page.goto("/catalog");
  const form = catalogForm(page);
  await form.search.pressSequentially("а");
  await expect(page).toHaveURL(/\?q=/);
  await expect(form.search).toBeFocused();

  await cards(page).first().click();
  await expect(page).toHaveURL(/\/item\//);
  await expect(page.getByRole("main")).toBeFocused();

  await page.locator(".back").click();
  await expect(page).toHaveURL("/catalog");
  await expect(page.getByRole("main")).toBeFocused();
});
