import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page, test } from "@playwright/test";
import addedLinks from "../data/added-links.json";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import { exportShelf, parseShelf, type Shelf, type Status } from "../src/marks/marks";
import { LEGACY_KEY, SHELF_KEY } from "../src/marks/store";

interface TestRecord {
  legacyId: string;
  slug: string;
  title: string;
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

async function seedLegacyOnce(page: Page, old: Record<string, string>) {
  await seedStorageOnce(page, { [LEGACY_KEY]: JSON.stringify(old) });
}

async function storedShelf(page: Page): Promise<Shelf> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY);
  return parseShelf(raw);
}

async function storedPlainShelf(page: Page) {
  const shelf = await storedShelf(page);
  return {
    marks: { ...shelf.marks },
    links: shelf.links,
    pending: { ...shelf.pending },
  };
}

function shelfForm(page: Page) {
  return {
    address: page.getByLabel("Адрес"),
    title: page.getByLabel("Название"),
    add: page.getByRole("button", { name: "Добавить", exact: true }),
  };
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

async function expectFileTarget(page: Page) {
  const input = page.getByLabel("Загрузить из файла");
  const inputBox = await input.boundingBox();
  const labelBox = await input.evaluate((node) => {
    if (!(node instanceof HTMLInputElement)) return null;
    const label = node.labels?.[0];
    if (label === undefined) return null;
    const style = getComputedStyle(label);
    if (style.display === "none" || style.visibility === "hidden") return null;
    const rect = label.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  const large = (box: { width: number; height: number } | null) =>
    box !== null && box.width >= 44 && box.height >= 44;
  expect(large(inputBox) || large(labelBox), "file input or its label").toBe(true);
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

test("Моя полка adds, validates, stores and removes own links", async ({ page }) => {
  await page.goto("/saved");
  await expect(page.getByRole("heading", { level: 2, name: "Моя полка" })).toBeVisible();
  await expect(
    page.getByText("Свои ссылки на то, что слушаете. Они хранятся только в этом браузере.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Файл с отметками" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Скачать файл", exact: true })).toBeVisible();
  await expect(page.getByLabel("Загрузить из файла")).toHaveCount(1);

  const form = shelfForm(page);
  await expect(page.locator("form").filter({ has: form.address })).toHaveCount(1);
  await expect(form.address).toBeVisible();
  await expect(form.title).toBeVisible();
  await expect(form.add).toBeVisible();

  await form.address.fill("example.org/show");
  await form.add.click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveText(
    "Нужен адрес, начинающийся с http:// или https://",
  );
  await form.address.fill("ftp://example.org/show");
  await form.add.click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveText(
    "Нужен адрес, начинающийся с http:// или https://",
  );

  const firstUrl = "https://example.org/show";
  const firstTitle = "Мой любимый подкаст";
  await form.address.fill(firstUrl);
  await form.title.fill(firstTitle);
  await form.add.click();
  const firstLink = page.getByRole("link", { name: firstTitle, exact: true });
  await expect(firstLink).toBeVisible();
  await expect(firstLink).toHaveAttribute("href", firstUrl);
  await expect(firstLink).toHaveAttribute("target", "_blank");
  await expect(firstLink).toHaveAttribute("rel", /\bnoopener\b/);
  await expect(firstLink).toHaveAttribute("rel", /\bnoreferrer\b/);
  const removeFirst = page.getByRole("button", {
    name: `Убрать «${firstTitle}»`,
    exact: true,
  });
  await expect(removeFirst).toBeVisible();
  await expect(removeFirst).toContainText("Убрать");

  await form.address.fill(firstUrl);
  await form.title.fill("Другое название");
  await form.add.click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveText(
    "Такая ссылка уже есть",
  );
  await expect(page.getByRole("link", { name: "Другое название", exact: true })).toHaveCount(0);
  await expect(firstLink).toHaveCount(1);

  const secondUrl = "https://second.example.org/library";
  await form.address.fill(secondUrl);
  await form.title.fill("");
  await form.add.click();
  await expect.poll(async () => (await storedShelf(page)).links.length).toBe(2);
  const secondStored = (await storedShelf(page)).links[1];
  expect(secondStored?.url).toBe(secondUrl);
  const secondTitle = secondStored?.title ?? "";
  expect(secondTitle).not.toBe("");
  const secondLink = page.getByRole("link", { name: secondTitle, exact: true });
  await expect(secondLink).toBeVisible();
  await expect(secondLink).toHaveAttribute("href", secondUrl);
  await expect(secondLink).toHaveAttribute("target", "_blank");
  await expect(secondLink).toHaveAttribute("rel", /\bnoopener\b/);
  await expect(secondLink).toHaveAttribute("rel", /\bnoreferrer\b/);
  await expect
    .poll(() => storedPlainShelf(page))
    .toEqual({
      marks: {},
      links: [
        { url: firstUrl, title: firstTitle },
        { url: secondUrl, title: secondTitle },
      ],
      pending: {},
    });

  await page.reload();
  await expect(page.getByRole("link", { name: firstTitle, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: secondTitle, exact: true })).toBeVisible();
  await page.getByRole("button", { name: `Убрать «${secondTitle}»`, exact: true }).click();
  await expect(page.getByRole("link", { name: secondTitle, exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: `Убрать «${secondTitle}»`, exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: firstTitle, exact: true })).toHaveCount(1);
  await expect
    .poll(() => storedPlainShelf(page))
    .toEqual({
      marks: {},
      links: [{ url: firstUrl, title: firstTitle }],
      pending: {},
    });

  await page.reload();
  await expect(page.getByRole("link", { name: firstTitle, exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: secondTitle, exact: true })).toHaveCount(0);
});

test("saved page keeps Моя полка and Файл с отметками below the record lists", async ({ page }) => {
  const want = recordAt(0);
  const done = recordAt(1);
  const link: OwnLink = { url: "https://example.org/own", title: "Своя ссылка" };
  await seedShelfOnce(page, { [want.slug]: "want", [done.slug]: "done" }, [link]);
  await page.goto("/saved");
  await expectCards(page, [want, done]);
  const doneHeading = page.getByRole("heading", { level: 2, name: "Дослушано" });
  const shelfHeading = page.getByRole("heading", { level: 2, name: "Моя полка" });
  const fileHeading = page.getByRole("heading", { level: 2, name: "Файл с отметками" });
  await expect(doneHeading).toBeVisible();
  await expect(shelfHeading).toBeVisible();
  await expect(fileHeading).toBeVisible();
  await expect(page.getByRole("link", { name: link.title, exact: true })).toBeVisible();

  const wantBox = await cards(page).first().boundingBox();
  const doneBox = await cards(page).last().boundingBox();
  const doneHeadingBox = await doneHeading.boundingBox();
  const shelfBox = await shelfHeading.boundingBox();
  const fileBox = await fileHeading.boundingBox();
  expect(wantBox?.y ?? 0).toBeLessThan(doneHeadingBox?.y ?? 0);
  expect(doneHeadingBox?.y ?? 0).toBeLessThan(doneBox?.y ?? 0);
  expect((doneBox?.y ?? 0) + (doneBox?.height ?? 0)).toBeLessThanOrEqual(shelfBox?.y ?? 0);
  expect(shelfBox?.y ?? 0).toBeLessThan(fileBox?.y ?? 0);
});

test("download gives exportShelf in na-sluh-otmetki.json with all saved statuses and links", async ({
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
    .poll(() => storedPlainShelf(page))
    .toEqual({
      marks: {
        [want.slug]: "want",
        [done.slug]: "done",
        [on.slug]: "on",
        [no.slug]: "no",
      },
      links: [],
      pending: {},
    });
  expect(await page.evaluate((key) => localStorage.getItem(key), LEGACY_KEY)).toBe(oldText);

  const form = shelfForm(page);
  const link: OwnLink = { url: "https://example.org/own", title: "Своя ссылка" };
  await form.address.fill(link.url);
  await form.title.fill(link.title);
  await form.add.click();
  await expect(page.getByRole("link", { name: link.title, exact: true })).toBeVisible();

  const button = page.getByRole("button", { name: "Скачать файл", exact: true });
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(download.suggestedFilename()).toBe("na-sluh-otmetki.json");
  const filePath = await download.path();
  if (filePath === null) throw new Error("Download has no local path");
  const text = await readFile(filePath, "utf8");
  const raw = await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY);
  expect(text).toBe(exportShelf(parseShelf(raw)));
  const data = JSON.parse(text) as Shelf & { app: string; version: number };
  expect(data.app).toBe("na-sluh");
  expect(data.version).toBe(1);
  expect(data.marks[want.slug]).toBe("want");
  expect(data.marks[done.slug]).toBe("done");
  expect(data.marks[on.slug]).toBe("on");
  expect(data.marks[no.slug]).toBe("no");
  expect(data.links).toEqual([link]);
  expect(data.pending).toEqual({});
});

test("loading a shelf file merges marks and links and reports success", async ({ page }) => {
  const existing = recordAt(0);
  const wantIn = recordAt(1);
  const doneIn = recordAt(2);
  const existingLink: OwnLink = { url: "https://example.org/existing", title: "Уже была" };
  await seedShelfOnce(page, { [existing.slug]: "want" }, [existingLink]);
  await page.goto("/saved");
  await expectCards(page, [existing]);
  await expect(page.getByRole("link", { name: existingLink.title, exact: true })).toBeVisible();

  const incomingLink: OwnLink = { url: "https://example.org/incoming", title: "Из файла" };
  const fileText = exportShelf(
    shelfWith({ [wantIn.slug]: "want", [doneIn.slug]: "done" }, [incomingLink], {
      "Старое название": "on",
    }),
  );
  const fileInput = page.getByLabel("Загрузить из файла");
  await expect(fileInput).toHaveCount(1);
  await expect(fileInput).toHaveAttribute("type", "file");
  await expect(fileInput).toHaveAttribute("accept", /\.json/);
  await fileInput.setInputFiles({
    name: "otmetki.json",
    mimeType: "application/json",
    buffer: Buffer.from(fileText, "utf8"),
  });
  const added = page.getByRole("status").filter({ hasText: "Отметки из файла добавлены." });
  await expect(added).toHaveCount(1);
  await expect(added).toHaveText("Отметки из файла добавлены.");
  await expectCards(page, [wantIn, existing, doneIn]);
  await expect(page.getByRole("heading", { level: 2, name: "Дослушано" })).toBeVisible();
  const importedLink = page.getByRole("link", { name: incomingLink.title, exact: true });
  await expect(importedLink).toBeVisible();
  await expect(importedLink).toHaveAttribute("href", incomingLink.url);
  await expect(importedLink).toHaveAttribute("target", "_blank");
  await expect(importedLink).toHaveAttribute("rel", /\bnoopener\b/);
  await expect(importedLink).toHaveAttribute("rel", /\bnoreferrer\b/);
  await expect(page.getByRole("link", { name: existingLink.title, exact: true })).toBeVisible();

  await expect
    .poll(() => storedPlainShelf(page))
    .toEqual({
      marks: {
        [existing.slug]: "want",
        [wantIn.slug]: "want",
        [doneIn.slug]: "done",
      },
      links: [existingLink, incomingLink],
      pending: { "Старое название": "on" },
    });
});

test("a corrupted or foreign file shows an error and keeps marks and links", async ({ page }) => {
  const record = recordAt(0);
  const link: OwnLink = { url: "https://example.org/keep", title: "Своя ссылка" };
  await seedShelfOnce(page, { [record.slug]: "want" }, [link]);
  const badFiles = [
    { name: "broken.json", content: "{ не json" },
    { name: "foreign.json", content: JSON.stringify({ hello: "world" }) },
  ];
  for (const file of badFiles) {
    await page.goto("/saved");
    await expectCards(page, [record]);
    await expect(page.getByRole("link", { name: link.title, exact: true })).toBeVisible();
    const before = await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY);
    await page.getByLabel("Загрузить из файла").setInputFiles({
      name: file.name,
      mimeType: "application/json",
      buffer: Buffer.from(file.content, "utf8"),
    });
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveText(
      "Файл не подошёл. Отметки не изменены.",
    );
    await expect(
      page.getByRole("status").filter({ hasText: "Отметки из файла добавлены." }),
    ).toHaveCount(0);
    await expectCards(page, [record]);
    await expect(page.getByRole("link", { name: link.title, exact: true })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY)).toBe(before);
  }
});

test("a file over 1 MB is rejected and keeps marks", async ({ page }) => {
  const record = recordAt(0);
  const other = recordAt(1);
  await seedShelfOnce(page, { [record.slug]: "want" });
  await page.goto("/saved");
  await expectCards(page, [record]);
  const before = await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY);
  const large = `${exportShelf(shelfWith({ [other.slug]: "done" }))}${" ".repeat(1024 * 1024)}`;
  expect(Buffer.byteLength(large, "utf8")).toBeGreaterThan(1024 * 1024);
  await page.getByLabel("Загрузить из файла").setInputFiles({
    name: "large.json",
    mimeType: "application/json",
    buffer: Buffer.from(large, "utf8"),
  });
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveText(
    "Файл не подошёл. Отметки не изменены.",
  );
  await expect(
    page.getByRole("status").filter({ hasText: "Отметки из файла добавлены." }),
  ).toHaveCount(0);
  await expectCards(page, [record]);
  expect(await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY)).toBe(before);
});

test("saved page has no horizontal scroll at 375 and phone controls meet the minimum size", async ({
  page,
}) => {
  const want = recordAt(0);
  const done = recordAt(1);
  const link: OwnLink = {
    url: "https://example.org/very/long/own/link",
    title: "Мой длинный список подкастов на каждый день и для долгих прогулок",
  };
  await seedShelfOnce(page, { [want.slug]: "want", [done.slug]: "done" }, [link]);
  await page.goto("/saved");
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  await expectCards(page, [want, done]);
  const ownLink = page.getByRole("link", { name: link.title, exact: true });
  await expect(ownLink).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Моя полка" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Файл с отметками" })).toBeVisible();

  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, `saved ${width}px`).toBeLessThanOrEqual(0);
  }

  await page.setViewportSize({ width: 375, height: 812 });
  await expectMinTargets(
    page.locator('button, select, input:not([type="file"]), header a').filter({ visible: true }),
  );
  await expectFileTarget(page);
  const linkBox = await ownLink.boundingBox();
  expect(linkBox).not.toBeNull();
  expect(linkBox?.width).toBeGreaterThanOrEqual(44);
  expect(linkBox?.height).toBeGreaterThanOrEqual(44);

  await page.goto(`/item/${want.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: want.title })).toBeVisible();
  await expectMinTargets(
    page.locator('button, select, input:not([type="file"]), header a').filter({ visible: true }),
  );
});
