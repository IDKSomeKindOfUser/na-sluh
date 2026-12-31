import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { GET as sitemapIndex } from "@/app/sitemap.xml/route";
import { GET as sitemapPart } from "@/app/sitemaps/[part]/route";
import { sitemapCount, sitemapEntries } from "@/catalog/queries";
import {
  escapeXml,
  parseSitemapPart,
  SITEMAP_PART_SIZE,
  sitemapIndexXml,
  sitemapPartCount,
  sitemapPartRange,
  sitemapUrlSetXml,
} from "@/catalog/sitemap";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";

const mocks = vi.hoisted(() => ({
  db: null as unknown,
  fail: false,
  partSize: 40_000,
}));

vi.mock("@/catalog/sitemap", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/catalog/sitemap")>();
  return {
    ...actual,
    get SITEMAP_PART_SIZE() {
      return mocks.partSize;
    },
  };
});

vi.mock("next/server", () => ({ connection: async () => {} }));

vi.mock("@/db/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db/client")>();
  return {
    ...actual,
    sharedDatabase: async () => {
      if (mocks.fail) throw new Error("база недоступна");
      return mocks.db;
    },
  };
});

const SITE = "https://na-sluh.example";

let db: Database;
let ids = new Map<string, number>();
let previousSiteUrl: string | undefined;

function idFor(slug: string): number {
  const id = ids.get(slug);
  if (id === undefined) throw new Error(`Нет записи ${slug}`);
  return id;
}

beforeAll(async () => {
  previousSiteUrl = process.env.SITE_URL;
  process.env.SITE_URL = SITE;
  db = await openDatabase();
  await db.insert(topics).values({ id: "stories", name: "Сказки", position: 1 });
  await db.insert(sources).values({ id: "radio", name: "Радио", host: "radio.example" });

  const record = {
    status: "published",
    topicId: "stories",
    title: "Запись",
    author: "Автор",
    kind: "audiobook",
    sitting: "parts",
    activities: ["cook"],
  } satisfies Partial<typeof entries.$inferInsert>;
  const rows = await db
    .insert(entries)
    .values([
      { ...record, slug: "first" },
      { ...record, slug: "review", status: "review" },
      { ...record, slug: "rejected", status: "rejected" },
      { ...record, slug: "hidden-link" },
      { ...record, slug: "unlinked" },
      { ...record, slug: "second" },
      { ...record, slug: "third" },
      { ...record, slug: "odd&slug" },
    ])
    .returning({ id: entries.id, slug: entries.slug });
  ids = new Map(rows.map((row) => [row.slug, row.id]));

  const free = { access: "free", basis: "author", sourceId: "radio", position: 1 } as const;
  const hidden = { hiddenAt: new Date("2025-01-01"), hiddenReason: "Снято" } as const;
  await db.insert(links).values([
    { ...free, entryId: idFor("first"), url: "https://radio.example/first" },
    { ...free, entryId: idFor("review"), url: "https://radio.example/review" },
    { ...free, entryId: idFor("rejected"), url: "https://radio.example/rejected" },
    {
      ...free,
      entryId: idFor("hidden-link"),
      url: "https://radio.example/hidden-link",
      ...hidden,
    },
    { ...free, entryId: idFor("second"), url: "https://radio.example/second" },
    { ...free, entryId: idFor("third"), url: "https://radio.example/third" },
    {
      ...free,
      entryId: idFor("third"),
      url: "https://radio.example/third-hidden",
      position: 2,
      ...hidden,
    },
    { ...free, entryId: idFor("odd&slug"), url: "https://radio.example/odd" },
  ]);
  mocks.db = db;
});

afterAll(async () => {
  if (previousSiteUrl === undefined) delete process.env.SITE_URL;
  else process.env.SITE_URL = previousSiteUrl;
  await closeDatabase(db);
});

function requestPart(part: string) {
  return sitemapPart(new Request(`${SITE}/sitemaps/${part}`), {
    params: Promise.resolve({ part }),
  });
}

function locs(xml: string): string[] {
  return [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1] ?? "");
}

test("запрос карты считает и отдаёт только опубликованные записи с видимой ссылкой по id", async () => {
  expect(await sitemapCount(db)).toBe(4);
  expect(await sitemapEntries(db)).toEqual(["first", "second", "third", "odd&slug"]);
  expect(await sitemapEntries(db, { limit: 2, offset: 0 })).toEqual(["first", "second"]);
  expect(await sitemapEntries(db, { limit: 2, offset: 2 })).toEqual(["third", "odd&slug"]);
  expect(await sitemapEntries(db, { limit: 10, offset: 3 })).toEqual(["odd&slug"]);
  expect(await sitemapEntries(db, { limit: 10, offset: 10 })).toEqual([]);
});

test("число частей и смещения учитывают два постоянных адреса первой части", () => {
  expect(SITEMAP_PART_SIZE).toBe(40_000);
  expect(sitemapPartCount(0, 5)).toBe(1);
  expect(sitemapPartCount(1, 5)).toBe(1);
  expect(sitemapPartCount(3, 5)).toBe(1);
  expect(sitemapPartCount(4, 5)).toBe(2);
  expect(sitemapPartCount(8, 5)).toBe(2);
  expect(sitemapPartCount(9, 5)).toBe(3);
  expect(sitemapPartCount(12, 5)).toBe(3);
  expect(sitemapPartCount(0)).toBe(1);
  expect(sitemapPartCount(80_000)).toBe(3);
  expect(sitemapPartRange(1, 5)).toEqual({ limit: 3, offset: 0 });
  expect(sitemapPartRange(2, 5)).toEqual({ limit: 5, offset: 3 });
  expect(sitemapPartRange(3, 5)).toEqual({ limit: 5, offset: 8 });
  expect(sitemapPartRange(1)).toEqual({ limit: 39_998, offset: 0 });
  expect(sitemapPartRange(2)).toEqual({ limit: 40_000, offset: 39_998 });
});

test("маленький размер части делит записи без пропусков и повторов", () => {
  const slugs = Array.from({ length: 12 }, (_, i) => `s-${i}`);
  const partSize = 5;
  const parts = sitemapPartCount(slugs.length, partSize);
  const collected = Array.from({ length: parts }, (_, index) => {
    const { limit, offset } = sitemapPartRange(index + 1, partSize);
    return slugs.slice(offset, offset + limit);
  });
  expect(collected).toEqual([
    ["s-0", "s-1", "s-2"],
    ["s-3", "s-4", "s-5", "s-6", "s-7"],
    ["s-8", "s-9", "s-10", "s-11"],
  ]);
});

test("номер части принимается только как число без ведущих нулей с .xml", () => {
  expect(parseSitemapPart("1.xml")).toBe(1);
  expect(parseSitemapPart("12.xml")).toBe(12);
  for (const bad of [
    "0.xml",
    "01.xml",
    "1",
    "abc.xml",
    "1.xml.bak",
    "",
    "1.XML",
    "-1.xml",
    "99999999999999999999999.xml",
  ]) {
    expect(parseSitemapPart(bad), bad).toBeNull();
  }
});

test("XML экранирует пять служебных символов", () => {
  expect(escapeXml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&apos;");
  expect(escapeXml("Запись & ещё")).toBe("Запись &amp; ещё");
  expect(escapeXml("https://example.test/item/a&b")).toBe("https://example.test/item/a&amp;b");
});

test("индекс перечисляет все части и всегда содержит хотя бы одну", () => {
  const xml = sitemapIndexXml("https://example.test/", 3);
  expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
  expect(xml).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
  expect(locs(xml)).toEqual([
    "https://example.test/sitemaps/1.xml",
    "https://example.test/sitemaps/2.xml",
    "https://example.test/sitemaps/3.xml",
  ]);
  expect(locs(sitemapIndexXml("https://example.test", 0))).toEqual([
    "https://example.test/sitemaps/1.xml",
  ]);
  expect(locs(sitemapIndexXml("https://example.test/a&b", 1))).toEqual([
    "https://example.test/a&amp;b/sitemaps/1.xml",
  ]);
});

test("первая часть ставит главную и каталог первыми, остальные части только записи", () => {
  const first = sitemapUrlSetXml("https://example.test", 1, ["first", "odd&slug"]);
  expect(first).toContain('<?xml version="1.0" encoding="UTF-8"?>');
  expect(first).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
  expect(locs(first)).toEqual([
    "https://example.test/",
    "https://example.test/catalog",
    "https://example.test/item/first",
    "https://example.test/item/odd&amp;slug",
  ]);
  expect(locs(sitemapUrlSetXml("https://example.test", 2, ["later"]))).toEqual([
    "https://example.test/item/later",
  ]);
  expect(locs(sitemapUrlSetXml("https://example.test", 2, [`&<>"'`]))).toEqual([
    "https://example.test/item/&amp;&lt;&gt;&quot;&apos;",
  ]);
});

test("части запроса карты совпадают с полным списком при маленьком размере", async () => {
  const all = await sitemapEntries(db);
  const partSize = 3;
  const parts = sitemapPartCount(await sitemapCount(db), partSize);
  expect(parts).toBe(2);
  const collected: string[] = [];
  for (let part = 1; part <= parts; part++) {
    const { limit, offset } = sitemapPartRange(part, partSize);
    collected.push(...(await sitemapEntries(db, { limit, offset })));
  }
  expect(collected).toEqual(all);
});

test("/sitemap.xml с одной частью отдаёт сам список адресов", async () => {
  mocks.fail = false;
  const response = await sitemapIndex();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/xml");
  const xml = await response.text();
  expect(xml).toContain("<urlset");
  expect(locs(xml)).toContain(`${SITE}/item/first`);
});

test("/sitemap.xml с несколькими частями отдаёт индекс", async () => {
  mocks.fail = false;
  mocks.partSize = 3;
  try {
    const xml = await (await sitemapIndex()).text();
    expect(xml).toContain("<sitemapindex");
    expect(locs(xml)).toEqual([`${SITE}/sitemaps/1.xml`, `${SITE}/sitemaps/2.xml`]);
  } finally {
    mocks.partSize = 40_000;
  }
});

test("/sitemaps/1.xml отдаёт опубликованные записи по id и экранирует адреса", async () => {
  mocks.fail = false;
  const response = await requestPart("1.xml");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/xml");
  const xml = await response.text();
  expect(xml).toContain("<urlset");
  expect(locs(xml)).toEqual([
    `${SITE}/`,
    `${SITE}/catalog`,
    `${SITE}/item/first`,
    `${SITE}/item/second`,
    `${SITE}/item/third`,
    `${SITE}/item/odd&amp;slug`,
  ]);
  for (const slug of ["review", "rejected", "hidden-link", "unlinked"]) {
    expect(xml).not.toContain(`/item/${slug}`);
  }
});

test("неверный номер части и номер за последней частью отдают 404", async () => {
  mocks.fail = false;
  for (const part of ["0.xml", "01.xml", "1", "abc.xml", "2.xml", "999.xml"]) {
    const response = await requestPart(part);
    expect(response.status, part).toBe(404);
  }
});

test("сбой базы отдаёт 500, а не пустую карту с кодом 200", async () => {
  mocks.fail = true;
  try {
    const index = await sitemapIndex();
    expect(index.status).toBe(500);
    expect(await index.text()).not.toContain("<sitemapindex");
    const part = await requestPart("1.xml");
    expect(part.status).toBe(500);
    expect(await part.text()).not.toContain("<urlset");
  } finally {
    mocks.fail = false;
  }
});
