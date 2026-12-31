import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import addedLinks from "../data/added-links.json";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import { exportShelf, type Status } from "../src/marks/marks";
import { SHELF_KEY } from "../src/marks/store";

const SITE = "https://na-sluh.vercel.app";
const SAVED_CHUNK_SIZE = 500;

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

const SEED_MARKER = "__e2e_page_bugs_seeded__";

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

async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const node = document.querySelector("main");
    return (
      node !== null &&
      Object.keys(node).some(
        (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactContainer$"),
      )
    );
  });
}

function meta(page: Page, property: string): Locator {
  return page.locator(`meta[property="${property}"]`);
}

function namedMeta(page: Page, name: string): Locator {
  return page.locator(`meta[name="${name}"]`);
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

test("privacy and saved carry their own link previews in both languages", async ({ page }) => {
  const previews = [
    {
      path: "/privacy",
      lang: "ru",
      title: "Конфиденциальность — На слух",
      description: "Что сайт «На слух» хранит в браузере и какие запросы уходят на другие сайты.",
      url: `${SITE}/privacy`,
      image: `${SITE}/og.png`,
      locale: "ru_RU",
      siteName: "На слух",
    },
    {
      path: "/en/privacy",
      lang: "en",
      title: "Privacy — Na Sluh",
      description:
        "What the Na Sluh site stores in your browser and which requests go to other sites.",
      url: `${SITE}/en/privacy`,
      image: `${SITE}/og-en.png`,
      locale: "en_GB",
      siteName: "Na Sluh",
    },
    {
      path: "/saved",
      lang: "ru",
      title: "Отложенное — На слух",
      description: "Записи, отмеченные вами: аудиокниги, подкасты и YouTube-каналы.",
      url: `${SITE}/saved`,
      image: `${SITE}/og.png`,
      locale: "ru_RU",
      siteName: "На слух",
    },
    {
      path: "/en/saved",
      lang: "en",
      title: "Saved — Na Sluh",
      description: "Records you marked: audiobooks, podcasts and YouTube channels.",
      url: `${SITE}/en/saved`,
      image: `${SITE}/og-en.png`,
      locale: "en_GB",
      siteName: "Na Sluh",
    },
  ] as const;

  for (const preview of previews) {
    await page.goto(preview.path);
    await expect(page.locator("html"), preview.path).toHaveAttribute("lang", preview.lang);
    await expect(meta(page, "og:title"), preview.path).toHaveAttribute("content", preview.title);
    await expect(meta(page, "og:description"), preview.path).toHaveAttribute(
      "content",
      preview.description,
    );
    await expect(meta(page, "og:url"), preview.path).toHaveAttribute("content", preview.url);
    await expect(meta(page, "og:image"), preview.path).toHaveAttribute("content", preview.image);
    await expect(meta(page, "og:type"), preview.path).toHaveAttribute("content", "website");
    await expect(meta(page, "og:site_name"), preview.path).toHaveAttribute(
      "content",
      preview.siteName,
    );
    await expect(meta(page, "og:locale"), preview.path).toHaveAttribute("content", preview.locale);
    await expect(namedMeta(page, "twitter:card"), preview.path).toHaveAttribute(
      "content",
      "summary_large_image",
    );
    await expect(namedMeta(page, "twitter:title"), preview.path).toHaveAttribute(
      "content",
      preview.title,
    );
    await expect(namedMeta(page, "twitter:description"), preview.path).toHaveAttribute(
      "content",
      preview.description,
    );
    await expect(namedMeta(page, "twitter:image"), preview.path).toHaveAttribute(
      "content",
      preview.image,
    );
  }
});

test("language switch on a 404 keeps the missing address and hydrates cleanly", async ({
  page,
}) => {
  const mismatches: string[] = [];
  page.on("pageerror", (error) => mismatches.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error" && message.type() !== "warning") return;
    const text = message.text();
    if (/hydrat|did not match|mismatch/i.test(text)) mismatches.push(text);
  });

  const cases = [
    { path: "/nothing-here", lang: "ru", target: "en", href: "/en/nothing-here" },
    { path: "/en/nothing-here", lang: "en", target: "ru", href: "/nothing-here" },
    { path: "/item/missing", lang: "ru", target: "en", href: "/en/item/missing" },
    { path: "/en/item/missing", lang: "en", target: "ru", href: "/item/missing" },
  ] as const;

  for (const { path, lang, target, href } of cases) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await waitForHydration(page);
    await expect(page.locator("html"), path).toHaveAttribute("lang", lang);
    const link = page.locator(`header a.lang-switch[hreflang="${target}"]`);
    await expect(link, path).toHaveAttribute("href", href);
    await expect(link, path).toHaveAttribute("lang", target);
  }

  expect(mismatches).toEqual([]);
});

test("saved keeps loaded cards when a later chunk fails and retries only missing ones", async ({
  page,
}) => {
  const first = recordAt(0);
  const second = recordAt(1);
  const third = recordAt(2);
  const marks: Record<string, Status> = {
    [first.slug]: "want",
    [second.slug]: "done",
  };
  for (let index = 0; index < SAVED_CHUNK_SIZE - 2; index += 1) {
    marks[`page-bug-filler-${index}`] = "want";
  }
  marks[third.slug] = "done";
  expect(Object.keys(marks)).toHaveLength(SAVED_CHUNK_SIZE + 1);
  const shelfRaw = exportShelf({ marks, links: [], pending: {} });
  await seedStorageOnce(page, { [SHELF_KEY]: shelfRaw });

  const requests: string[][] = [];
  let failLaterChunks = true;
  const entriesRoute = async (route: Route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const body = JSON.parse(request.postData() ?? "{}") as { slugs?: string[] };
    requests.push(body.slugs ?? []);
    if (!failLaterChunks || requests.length === 1) return route.continue();
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "Не получилось" }),
    });
  };
  await page.route("**/api/entries", entriesRoute);

  await page.goto("/saved");
  await expect(card(page, first)).toHaveCount(1);
  await expect(card(page, second)).toHaveCount(1);
  await expect(card(page, third)).toHaveCount(0);
  const alert = page.locator("main").getByRole("alert");
  await expect(alert).toContainText("Не получилось загрузить записи");
  const retry = page.getByRole("button", { name: "Попробовать ещё", exact: true });
  await expect(retry).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toHaveLength(SAVED_CHUNK_SIZE);
  expect(requests[1]).toEqual([third.slug]);

  failLaterChunks = false;
  await retry.click();
  await expect(card(page, third)).toHaveCount(1);
  await expect(card(page, third).locator("h3")).toHaveText(third.title);
  await expect(card(page, first)).toHaveCount(1);
  await expect(card(page, second)).toHaveCount(1);
  await expect(alert).toHaveCount(0);
  expect(requests).toHaveLength(3);
  expect(requests[2]).toEqual([third.slug]);
});
