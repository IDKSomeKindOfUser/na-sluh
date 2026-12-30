import { expect, type Page, test } from "@playwright/test";
import {
  canAddLink,
  canRestore,
  exportShelf,
  MAX_FILE_BYTES,
  parseShelf,
  type Shelf,
  type Status,
} from "../src/marks/marks";
import { SHELF_KEY } from "../src/marks/store";

type OwnLink = { url: string; title: string };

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

function shelfWith(marks: Record<string, Status>, links: OwnLink[] = []): Shelf {
  return { marks, links, pending: {} };
}

async function seedShelfOnce(page: Page, marks: Record<string, Status>, links: OwnLink[] = []) {
  await seedStorageOnce(page, { [SHELF_KEY]: exportShelf(shelfWith(marks, links)) });
}

async function storedLinks(page: Page): Promise<OwnLink[]> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY);
  return parseShelf(raw).links;
}

async function rowKinds(page: Page): Promise<string[]> {
  return page.locator(".shelf-list > li").evaluateAll((nodes) =>
    nodes.map((node) => {
      const link = node.querySelector(".shelf-link");
      return link?.getAttribute("href") ?? "removed";
    }),
  );
}

async function rowTop(page: Page, title: string): Promise<number> {
  const row = page
    .locator(".shelf-list > li")
    .filter({ has: page.getByRole("link", { name: title, exact: true }) });
  const box = await row.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { top: rect.top + window.scrollY };
  });
  return box.top;
}

function placeholders(page: Page) {
  return page.locator(".shelf-list > li").filter({ hasText: "Ссылка убрана." });
}

function nearLimitLinks(): OwnLink[] {
  const links: OwnLink[] = [];
  for (let index = 0; index < 960; index += 1) {
    links.push({
      url: `https://example.org/${index}-${"a".repeat(890)}`,
      title: `Ссылка ${index} ${"b".repeat(20)}`,
    });
  }
  return links;
}

test("T1: a shelf that only fits the file limit restores a removed link", async ({ page }) => {
  const links = nearLimitLinks();
  const shelf = shelfWith({}, links);
  expect(Buffer.byteLength(exportShelf(shelf), "utf8")).toBeLessThanOrEqual(MAX_FILE_BYTES);
  expect(canAddLink(shelf)).toBe(false);
  expect(canRestore(shelf)).toBe(true);

  await seedShelfOnce(page, {}, links);
  await page.goto("/saved");
  const oldIndex = 480;
  const target = links[oldIndex];
  if (target === undefined) throw new Error("No link at the chosen index");

  const remove = page.getByRole("button", { name: `Убрать «${target.title}»`, exact: true });
  await expect(remove).toBeVisible();
  await remove.click();
  await expect.poll(async () => (await storedLinks(page)).length).toBe(links.length - 1);

  const undo = page.getByRole("button", { name: /^Вернуть/ });
  await expect(undo).toHaveCount(1);
  await undo.click();
  await expect
    .poll(async () => {
      const stored = await storedLinks(page);
      return { count: stored.length, url: stored[oldIndex]?.url ?? null };
    })
    .toEqual({ count: links.length, url: target.url });
});

test("T2: several placeholders stay in place, restore in any order and clear on add", async ({
  page,
}) => {
  const a: OwnLink = { url: "https://example.org/a", title: "Ссылка А" };
  const b: OwnLink = { url: "https://example.org/b", title: "Ссылка Б" };
  const c: OwnLink = { url: "https://example.org/c", title: "Ссылка В" };
  const d: OwnLink = { url: "https://example.org/d", title: "Ссылка Г" };
  const all = [a, b, c, d];
  const e: OwnLink = { url: "https://example.org/e", title: "Новая ссылка" };
  await seedShelfOnce(page, {}, all);
  await page.goto("/saved");
  await expect.poll(() => rowKinds(page)).toEqual(all.map((link) => link.url));
  const dTop = await rowTop(page, d.title);

  await page.getByRole("button", { name: `Убрать «${b.title}»`, exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual([a, c, d]);
  await expect(placeholders(page)).toHaveCount(1);
  expect(Math.abs((await rowTop(page, d.title)) - dTop)).toBeLessThanOrEqual(1);

  await page.getByRole("button", { name: `Убрать «${c.title}»`, exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual([a, d]);
  await expect(placeholders(page)).toHaveCount(2);
  expect(Math.abs((await rowTop(page, d.title)) - dTop)).toBeLessThanOrEqual(1);
  await expect.poll(() => rowKinds(page)).toEqual([a.url, "removed", "removed", d.url]);

  const live = page.locator(".shelf .sr[role='status']");
  await expect(live).toHaveCount(1);
  await expect(live).toHaveText(`Ссылка убрана: ${c.title}`);
  await expect(page.getByRole("status").filter({ hasText: "Ссылка убрана" })).toHaveCount(1);

  const undoB = page.getByRole("button", { name: `Вернуть «${b.title}»`, exact: true });
  const undoC = page.getByRole("button", { name: `Вернуть «${c.title}»`, exact: true });
  await expect(undoB).toBeVisible();
  await expect(undoB).toHaveText("Вернуть");
  await expect(undoC).toBeVisible();
  await expect(undoC).toHaveText("Вернуть");
  await expect(undoC).toBeFocused();

  await undoB.click();
  await expect.poll(() => storedLinks(page)).toEqual([a, b, d]);
  await expect(undoB).toHaveCount(0);
  await expect(undoC).toBeVisible();
  await expect.poll(() => rowKinds(page)).toEqual([a.url, b.url, "removed", d.url]);
  await expect(
    page.getByRole("button", { name: `Убрать «${b.title}»`, exact: true }),
  ).toBeFocused();

  await undoC.click();
  await expect.poll(() => storedLinks(page)).toEqual(all);
  await expect.poll(() => rowKinds(page)).toEqual(all.map((link) => link.url));
  await expect(placeholders(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Вернуть/ })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Ссылка убрана" })).toHaveCount(0);
  await expect(live).toHaveCount(1);
  await expect(live).toHaveText("");
  await expect(
    page.getByRole("button", { name: `Убрать «${c.title}»`, exact: true }),
  ).toBeFocused();

  await page.getByRole("button", { name: `Убрать «${b.title}»`, exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual([a, c, d]);
  await page.getByRole("button", { name: `Убрать «${c.title}»`, exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual([a, d]);
  await expect(placeholders(page)).toHaveCount(2);

  await page.getByRole("button", { name: `Вернуть «${c.title}»`, exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual([a, c, d]);
  await expect.poll(() => rowKinds(page)).toEqual([a.url, "removed", c.url, d.url]);
  await expect(
    page.getByRole("button", { name: `Вернуть «${b.title}»`, exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: `Вернуть «${b.title}»`, exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual(all);
  await expect.poll(() => rowKinds(page)).toEqual(all.map((link) => link.url));
  await expect(placeholders(page)).toHaveCount(0);

  await page.getByRole("button", { name: `Убрать «${b.title}»`, exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual([a, c, d]);
  await page.getByRole("button", { name: `Убрать «${c.title}»`, exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual([a, d]);
  await expect(placeholders(page)).toHaveCount(2);

  await page.getByLabel("Адрес").fill(e.url);
  await page.getByLabel("Название").fill(e.title);
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual([a, d, e]);
  await expect.poll(() => rowKinds(page)).toEqual([a.url, d.url, e.url]);
  await expect(placeholders(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Вернуть/ })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Ссылка убрана" })).toHaveCount(0);
});

test("T3: the file hint sits below the file buttons with a gap", async ({ page }) => {
  await page.goto("/saved");
  const hint = page.locator("#file-hint");
  const fileButton = page.locator(".file-actions .file-button");
  await expect(hint).toBeVisible();
  const hintBox = await hint.boundingBox();
  const buttonBox = await fileButton.boundingBox();
  expect(hintBox).not.toBeNull();
  expect(buttonBox).not.toBeNull();
  if (hintBox === null || buttonBox === null) return;

  const bottom = buttonBox.y + buttonBox.height;
  expect(hintBox.y).toBeGreaterThanOrEqual(bottom);
  const gap = hintBox.y - bottom;
  expect(gap).toBeGreaterThanOrEqual(8);
  expect(gap).toBeLessThanOrEqual(20);
});

test("T4: removing a link clears the obsolete duplicate alert without moving rows", async ({
  page,
}) => {
  const a: OwnLink = { url: "https://example.org/a", title: "Ссылка А" };
  const b: OwnLink = { url: "https://example.org/b", title: "Ссылка Б" };
  await seedShelfOnce(page, {}, [a, b]);
  await page.goto("/saved");

  const address = page.getByLabel("Адрес");
  await address.fill(a.url);
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  const alert = page.getByText("Такая ссылка уже есть", { exact: true });
  await expect(alert).toBeVisible();
  await expect(address).toHaveAttribute("aria-invalid", "true");
  const bTop = await rowTop(page, b.title);

  await page.getByRole("button", { name: `Убрать «${a.title}»`, exact: true }).click();
  await expect.poll(() => storedLinks(page)).toEqual([b]);
  await expect(alert).toBeHidden();
  await expect(address).not.toHaveAttribute("aria-invalid", "true");
  expect(Math.abs((await rowTop(page, b.title)) - bTop)).toBeLessThanOrEqual(1);
});
