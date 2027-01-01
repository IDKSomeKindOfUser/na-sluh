import { expect, type Locator, type Page, test } from "@playwright/test";
import addedLinks from "../data/added-links.json";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import { exportShelf, type Status } from "../src/marks/marks";
import { SHELF_KEY } from "../src/marks/store";

interface TestRecord {
  slug: string;
  title: string;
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
  records.push({ slug: record.entry.slug, title: record.entry.title });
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

function card(page: Page, record: TestRecord): Locator {
  return page.locator(`.patch .block[href="/item/${record.slug}"]`);
}

test.beforeEach(async ({ page }) => {
  // The tests only talk to the local site; any external request is blocked.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    return local ? route.continue() : route.abort();
  });
});

test("saved page loads marked records by slugs, keeps marks on failure and retries", async ({
  page,
}) => {
  const want = recordAt(0);
  const done = recordAt(1);
  const unmarked = recordAt(4);
  const marks: Record<string, Status> = { [want.slug]: "want", [done.slug]: "done" };
  const shelfRaw = exportShelf({ marks, links: [], pending: {} });
  await seedStorageOnce(page, { [SHELF_KEY]: shelfRaw });

  let failEntries = false;
  const requests: string[] = [];
  await page.route("**/api/entries", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    requests.push(request.postData() ?? "");
    if (failEntries) {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Не получилось" }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto("/saved");
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  await expect(card(page, want)).toHaveCount(1);
  await expect(card(page, want).locator("h3")).toHaveText(want.title);
  await expect(card(page, done)).toHaveCount(1);
  await expect(card(page, done).locator("h3")).toHaveText(done.title);

  const raw = await page.request.get("/saved");
  expect(raw.ok()).toBe(true);
  expect(await raw.text()).not.toContain(unmarked.title);

  failEntries = true;
  await page.reload();
  await expect(page.getByText("Не получилось загрузить записи", { exact: true })).toBeVisible();
  const retry = page.getByRole("button", { name: "Попробовать ещё", exact: true });
  await expect(retry).toBeVisible();
  await expect(retry).toBeEnabled();
  expect(await page.evaluate((key) => localStorage.getItem(key), SHELF_KEY)).toBe(shelfRaw);

  failEntries = false;
  await retry.click();
  // The card lands under the pointer and would draw its hover copy of the title.
  await page.mouse.move(0, 0);
  await expect(card(page, want)).toHaveCount(1);
  await expect(card(page, want).locator("h3")).toHaveText(want.title);
  await expect(card(page, done)).toHaveCount(1);
  await expect(card(page, done).locator("h3")).toHaveText(done.title);

  await page.evaluate((key) => localStorage.removeItem(key), SHELF_KEY);
  const before = requests.length;
  await page.reload();
  await expect(page.getByText("Пока ничего не отложено", { exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(requests.length).toBe(before);
});
