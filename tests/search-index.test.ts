import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { TOPIC_THRESHOLD } from "@/catalog/filters";
import { catalogTopics, searchCatalog } from "@/catalog/queries";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import type { Activity } from "@/home/types";

const defaults = { query: "", topic: null, kind: null, sitting: null, page: 1 } as const;

const hidden = { hiddenAt: new Date("2025-01-01T00:00:00Z"), hiddenReason: "Снято" };

let db: Database;

beforeAll(async () => {
  db = await openDatabase();
  await db.insert(topics).values([
    { id: "enough", name: "Достаточно", position: 4 },
    { id: "double", name: "Двойная", position: 3 },
    { id: "hidden", name: "Скрытая", position: 2 },
    { id: "rare", name: "Редкая", position: 5 },
    { id: "empty", name: "Пустая", position: 1 },
    { id: "search", name: "Поиск", position: 6 },
  ]);
  await db.insert(sources).values({ id: "radio", name: "Радио", host: "radio.example" });

  const record = {
    status: "published" as const,
    kind: "audiobook" as const,
    author: "Автор",
    activities: ["cook"] as Activity[],
    sitting: "hour" as const,
  };
  const rows = await db
    .insert(entries)
    .values([
      ...Array.from({ length: TOPIC_THRESHOLD }, (_, i) => ({
        ...record,
        slug: `enough-${i}`,
        title: `Книга ${i}`,
        topicId: "enough",
      })),
      ...Array.from({ length: TOPIC_THRESHOLD - 1 }, (_, i) => ({
        ...record,
        slug: `double-${i}`,
        title: `Двойная ${i}`,
        topicId: "double",
      })),
      ...Array.from({ length: TOPIC_THRESHOLD - 1 }, (_, i) => ({
        ...record,
        slug: `hidden-${i}`,
        title: `Скрытая ${i}`,
        topicId: "hidden",
      })),
      { ...record, slug: "hidden-only", title: "Только скрытая", topicId: "hidden" },
      ...Array.from({ length: TOPIC_THRESHOLD - 1 }, (_, i) => ({
        ...record,
        slug: `rare-${i}`,
        title: `Редкая ${i}`,
        topicId: "rare",
      })),
      {
        ...record,
        slug: "elka",
        title: "Зимняя Ёлка",
        author: "Пётр Иванов",
        topicId: "search",
      },
      {
        ...record,
        slug: "ezhik",
        title: "Ёжик в тумане",
        author: "Сергей Козлов",
        topicId: "search",
      },
      {
        ...record,
        slug: "kvazimodo",
        title: "Квазимодо",
        author: "Виктор Гюго",
        topicId: "search",
      },
    ])
    .returning({ id: entries.id, slug: entries.slug });

  const free = { sourceId: "radio", position: 1, access: "free", basis: "author" } as const;
  await db.insert(links).values([
    ...rows
      .filter(({ slug }) => slug !== "hidden-only")
      .map(({ id, slug }) => ({
        ...free,
        entryId: id,
        url: `https://radio.example/${slug}`,
      })),
    ...rows
      .filter(({ slug }) => slug === "double-0")
      .map(({ id }) => ({
        ...free,
        entryId: id,
        position: 2,
        url: "https://radio.example/double-second",
      })),
    ...rows
      .filter(({ slug }) => slug === "hidden-only")
      .map(({ id }) => ({
        ...free,
        entryId: id,
        url: "https://radio.example/hidden-only",
        ...hidden,
      })),
  ]);
});

afterAll(async () => {
  await closeDatabase(db);
});

test("после миграции есть индексы поиска, порядка каталога и видимых ссылок", async () => {
  const result = (await db.execute(
    sql`select indexname, indexdef from pg_indexes where schemaname = 'public'`,
  )) as { rows: { indexname: string; indexdef: string }[] };
  const indexes = new Map(result.rows.map((row) => [row.indexname, row.indexdef]));

  const title = indexes.get("entries_title_trgm");
  const author = indexes.get("entries_author_trgm");
  expect(title).toBeDefined();
  expect(author).toBeDefined();
  for (const definition of [title, author]) {
    expect(definition).toMatch(/USING gin/i);
    expect(definition).toContain("gin_trgm_ops");
    expect(definition).toMatch(/translate\(lower\(/i);
    expect(definition).toContain("'ё'");
    expect(definition).toContain("'е'");
  }
  expect(title).toMatch(/title/i);
  expect(author).toMatch(/author/i);

  const order = indexes.get("entries_catalog_order");
  expect(order).toBeDefined();
  expect(order).toMatch(/\(cover IS NULL\)/i);
  expect(order).toMatch(/added_on DESC NULLS LAST/i);
  expect(order).toMatch(/WHERE \(status = 'published'/i);

  const visible = indexes.get("links_visible_entry");
  expect(visible).toBeDefined();
  expect(visible).toMatch(/entry_id/);
  expect(visible).toMatch(/WHERE \(hidden_at IS NULL\)/i);
});

test("поиск с е и ё и по части слова находит записи", async () => {
  const found = async (query: string) =>
    (await searchCatalog(db, { ...defaults, query })).entries.map((entry) => entry.slug);

  expect(await found("елка")).toEqual(["elka"]);
  expect(await found("ёлка")).toEqual(["elka"]);
  expect(await found("елк")).toEqual(["elka"]);
  expect(await found("зимн")).toEqual(["elka"]);
  expect(await found("петр")).toEqual(["elka"]);
  expect(await found("пётр")).toEqual(["elka"]);
  expect(await found("ежик")).toEqual(["ezhik"]);
  expect(await found("ёжик")).toEqual(["ezhik"]);
  expect(await found("туман")).toEqual(["ezhik"]);
  expect(await found("квазим")).toEqual(["kvazimodo"]);
  expect(await found("щщщ")).toEqual([]);
});

test("темы идут по позиции, порог считает видимые записи один раз, скрытые ссылки не считаются", async () => {
  const ids = (options: { id: string }[]) => options.map((option) => option.id);

  expect(ids(await catalogTopics(db, null))).toEqual(["enough"]);
  expect(ids(await catalogTopics(db, "unknown"))).toEqual(["enough"]);
  expect(ids(await catalogTopics(db, "empty"))).toEqual(["empty", "enough"]);
  expect(ids(await catalogTopics(db, "double"))).toEqual(["double", "enough"]);
  expect(ids(await catalogTopics(db, "hidden"))).toEqual(["hidden", "enough"]);
  expect(ids(await catalogTopics(db, "rare"))).toEqual(["enough", "rare"]);
});
