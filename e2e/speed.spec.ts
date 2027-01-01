import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { PAGE_SIZE } from "../src/catalog/filters";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import { DEFAULT_COLOR, KIND_LABELS } from "../src/home/format";
import type { HomeEntry, Sitting } from "../src/home/types";

const prepared = prepareLegacy({ items: legacy, covers, linkFacts } as LegacyData);

const homeEntries: HomeEntry[] = [];
for (const [index, record] of prepared.entries()) {
  if (record.entry.status !== "published") continue;
  const main = record.links.find((link) => link.hiddenAt === null);
  if (main === undefined) continue;
  const entry = record.entry;
  if (entry.activities.length === 0) continue;
  const coverKey = entry.cover ?? null;
  homeEntries.push({
    id: index + 1,
    slug: entry.slug,
    title: entry.title,
    author: entry.author,
    note: entry.note ?? null,
    kind: entry.kind ?? "podcast",
    topic: entry.topicId,
    activities: entry.activities,
    sitting: entry.sitting ?? null,
    addedOn: entry.addedOn ?? null,
    cover:
      coverKey === null
        ? null
        : {
            src: `/covers/${coverKey}.webp`,
            width: entry.coverWidth ?? 0,
            height: entry.coverHeight ?? 0,
          },
    color: entry.color ?? null,
    link: {
      url: main.url,
      source: main.sourceId,
      paid: main.access === "paid",
      isSearch: main.isSearch ?? false,
      durationMinutes: main.durationMinutes ?? null,
    },
  });
}

function homePick(activity: "cook" | "clean"): HomeEntry {
  const candidates = homeEntries.filter((entry) => entry.activities.includes(activity));
  let pool: HomeEntry[] = [];
  for (const sitting of ["short", "hour", "parts", null] as (Sitting | null)[]) {
    pool = candidates.filter((entry) => entry.sitting === sitting);
    if (pool.length > 0) break;
  }
  const sorted = [...pool].sort((a, b) => {
    const aCover = a.cover === null ? 1 : 0;
    const bCover = b.cover === null ? 1 : 0;
    if (aCover !== bCover) return aCover - bCover;
    if (a.addedOn !== b.addedOn) {
      if (a.addedOn === null) return 1;
      if (b.addedOn === null) return -1;
      return a.addedOn < b.addedOn ? 1 : -1;
    }
    return a.id - b.id;
  });
  const pick = sorted[0];
  if (pick === undefined) throw new Error(`No home record for ${activity}`);
  return pick;
}

const youtubeCards = Math.min(
  PAGE_SIZE,
  prepared.filter(({ entry }) => entry.status === "published" && entry.kind === "youtube").length,
);
const defaultPick = homePick("cook");
const cleanPick = homePick("clean");
const otherActivityTitles = new Set(
  homeEntries.filter((entry) => !entry.activities.includes("clean")).map((entry) => entry.title),
);

declare global {
  interface Window {
    __h1Seen?: string[];
  }
}

async function cacheControl(request: APIRequestContext, path: string): Promise<string> {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return response.headers()["cache-control"] ?? "";
}

function maxAge(header: string): number | null {
  for (const part of header.split(",")) {
    const match = /^\s*max-age=(\d+)\s*$/i.exec(part.trim());
    if (match?.[1] !== undefined) return Number(match[1]);
  }
  return null;
}

function isRscRequest(request: { url(): string; headers(): Record<string, string> }): boolean {
  const url = new URL(request.url());
  if (url.searchParams.has("_rsc")) return true;
  return Object.keys(request.headers()).some((key) => key.toLowerCase() === "rsc");
}

async function expectNavigationWithoutFetch(
  page: Page,
  targetPath: string,
  navigate: () => Promise<void>,
  expectedHeading: string,
) {
  const seen: string[] = [];
  let recording = true;
  const onRequest = (request: import("@playwright/test").Request) => {
    if (!recording) return;
    const path = new URL(request.url()).pathname;
    // Background prefetches for other links on the new page are not the navigation itself.
    if (request.resourceType() === "document" || (isRscRequest(request) && path === targetPath)) {
      seen.push(`${request.resourceType()} ${request.url()}`);
    }
  };
  page.on("request", onRequest);
  const started = Date.now();
  await navigate();
  const budget = Math.max(1, 1000 - (Date.now() - started));
  try {
    await expect(
      page.getByRole("heading", { level: 1, name: expectedHeading, exact: true }),
    ).toBeVisible({ timeout: budget });
    expect(
      Date.now() - started,
      `heading "${expectedHeading}" appeared in time`,
    ).toBeLessThanOrEqual(1000);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
  } finally {
    recording = false;
    page.off("request", onRequest);
  }
  expect(seen, `document or RSC requests after click before "${expectedHeading}"`).toEqual([]);
}

test("public pages and records share a cache lifetime, a chosen home record does not", async ({
  request,
}) => {
  for (const path of ["/", "/saved", "/item/podlodka"]) {
    const cache = await cacheControl(request, path);
    expect(cache, path).toMatch(/\bs-maxage=3600\b/);
  }
  // The catalogue is rendered on request; the hosting network keeps its answer instead.
  const catalogue = await request.get("/catalog");
  expect(catalogue.headers()["vercel-cdn-cache-control"]).toMatch(/\bs-maxage=3600\b/);
  const chosen = await cacheControl(request, "/?do=clean");
  expect(chosen).not.toMatch(/\bs-maxage=3600\b/);
  expect(chosen).toMatch(/private|no-store/i);
  const utm = await cacheControl(request, "/?utm_source=x");
  expect(utm).toMatch(/\bs-maxage=3600\b/);
});

test("without JavaScript the pages show their records, cards and first-HTML colour", async ({
  browser,
  baseURL,
  request,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  try {
    await page.goto("/");
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toBeVisible();
    const titleLink = heading.getByRole("link");
    await expect(titleLink).toHaveText(defaultPick.title);
    await expect(titleLink).toHaveAttribute("href", `/item/${defaultPick.slug}`);
    await expect(
      page.locator("header").getByRole("link", { name: "Каталог", exact: true }),
    ).toHaveAttribute("href", "/catalog");
    await expect(
      page.locator("header").getByRole("link", { name: "Отложенное", exact: true }),
    ).toHaveAttribute("href", "/saved");
    await expect(
      page.getByRole("link", { name: /^(Слушать|Открыть|Искать)/ }).first(),
    ).toBeVisible();
    expect(await page.locator(".patch .block").count()).toBeGreaterThan(0);

    await page.goto("/catalog");
    await expect(
      page.getByRole("heading", { level: 1, name: "Каталог", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".patch .block")).toHaveCount(PAGE_SIZE);

    await page.goto("/catalog?kind=youtube");
    const cards = page.locator(".patch .block");
    await expect(cards).toHaveCount(youtubeCards);
    const labels = await cards.locator("p").allInnerTexts();
    for (const label of labels) {
      expect(label).toContain(KIND_LABELS.youtube);
    }

    const cleanResponse = await request.get("/?do=clean");
    expect(cleanResponse.status()).toBe(200);
    const cleanHtml = await cleanResponse.text();
    expect(cleanHtml).toContain(`:root{background-color:${cleanPick.color ?? DEFAULT_COLOR}}`);

    await page.goto("/?do=clean");
    const cleanHeading = page.getByRole("heading", { level: 1 });
    await expect(cleanHeading).toHaveText(cleanPick.title);
    await expect(cleanHeading.getByRole("link")).toHaveAttribute("href", `/item/${cleanPick.slug}`);
  } finally {
    await context.close();
  }
});

test("canonical links name the right page and filtered catalogue is noindex", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  try {
    const cases = [
      { path: "/", canonical: "/", noindex: false },
      { path: "/catalog", canonical: "/catalog", noindex: false },
      { path: "/catalog?page=2", canonical: "/catalog?page=2", noindex: false },
      { path: "/catalog?kind=youtube", canonical: "/catalog", noindex: true },
    ] as const;
    for (const item of cases) {
      await page.goto(item.path);
      const href = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(href, item.path).not.toBeNull();
      const url = new URL(href ?? "", baseURL);
      expect(url.origin, item.path).toBe("https://na-sluh.vercel.app");
      expect(`${url.pathname}${url.search}`, item.path).toBe(item.canonical);
      const robots = page.locator('meta[name="robots"]');
      if (item.noindex) {
        await expect(robots, item.path).toHaveAttribute("content", /noindex/);
      }
    }
  } finally {
    await context.close();
  }
});

test("clicking Каталог from home needs no document or RSC request", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const link = page.locator("header").getByRole("link", { name: "Каталог", exact: true });
  await expectNavigationWithoutFetch(page, "/catalog", () => link.click(), "Каталог");
  expect(new URL(page.url()).pathname).toBe("/catalog");
});

test("clicking Отложенное from home needs no document or RSC request", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const link = page.locator("header").getByRole("link", { name: "Отложенное", exact: true });
  await expectNavigationWithoutFetch(page, "/saved", () => link.click(), "Отложенное");
  expect(new URL(page.url()).pathname).toBe("/saved");
});

test("clicking a visible card from home needs no document or RSC request", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const card = page.locator(".patch .block").first();
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  const href = await card.getAttribute("href");
  expect(href).toMatch(/^\/item\//);
  const title = (await card.locator("h3").innerText()).trim();
  const targetPath = new URL(href ?? "/", page.url()).pathname;
  await expectNavigationWithoutFetch(page, targetPath, () => card.click(), title);
  expect(new URL(page.url()).pathname).toBe(targetPath);
});

test("back from the catalogue to the clean home shows the clean record at once", async ({
  page,
}) => {
  await page.goto("/?do=clean");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(cleanPick.title);
  await page.locator("header").getByRole("link", { name: "Каталог", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
  await page
    .waitForFunction(
      () => document.getAnimations().every((animation) => animation.playState !== "running"),
      undefined,
      { timeout: 3000 },
    )
    .catch(() => {});
  await page.evaluate(() => {
    const seen: string[] = [];
    window.__h1Seen = seen;
    const record = () => {
      for (const node of document.querySelectorAll("h1")) {
        const text = (node.textContent ?? "").trim();
        if (text !== "" && !seen.includes(text)) seen.push(text);
      }
    };
    record();
    const observer = new MutationObserver(record);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  const before = await page.evaluate(() => window.__h1Seen?.length ?? 0);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(cleanPick.title, {
    timeout: 1000,
  });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const seen = await page.evaluate(() => window.__h1Seen);
  expect(seen).toBeDefined();
  if (seen === undefined) return;
  const after = seen.slice(before);
  expect(after).toContain(cleanPick.title);
  const foreign = after.filter((text) => text !== cleanPick.title && text !== "Каталог");
  expect(foreign, `h1 texts after back: ${JSON.stringify(after)}`).toEqual([]);
  for (const text of after) {
    expect(otherActivityTitles.has(text), `another activity's record in h1: ${text}`).toBe(false);
  }
});

test("covers are cached for at least a week and worker or offline files are not", async ({
  request,
}) => {
  const coverKey = Object.keys(covers)[0];
  expect(coverKey).toBeDefined();
  if (coverKey === undefined) return;
  const weekSeconds = 7 * 24 * 60 * 60;
  const cover = await request.get(`/covers/${coverKey}.webp`);
  expect(cover.status()).toBe(200);
  const coverHeader = cover.headers()["cache-control"] ?? "";
  const coverAge = maxAge(coverHeader);
  expect(coverAge, coverHeader).not.toBeNull();
  expect(coverAge ?? 0, coverHeader).toBeGreaterThanOrEqual(weekSeconds);

  for (const path of ["/sw.js", "/offline-sw.js", "/offline.html"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const header = response.headers()["cache-control"] ?? "";
    const age = maxAge(header);
    if (age !== null) expect(age, `${path}: ${header}`).toBeLessThan(weekSeconds);
  }
});

test("unknown record answers 404 with its title", async ({ page }) => {
  const response = await page.goto("/item/net-takoy");
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { level: 1, name: "Такой записи нет", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveTitle("Такой записи нет — На слух");
});
