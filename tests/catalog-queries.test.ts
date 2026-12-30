import { afterAll, beforeAll, expect, test } from "vitest";
import { type CatalogFilters, PAGE_SIZE, TOPIC_THRESHOLD } from "@/catalog/filters";
import { catalogTopics, entryBySlug, searchCatalog, similarEntries } from "@/catalog/queries";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import type { HomeEntry } from "@/home/types";

const defaults: CatalogFilters = {
  query: "",
  topic: null,
  kind: null,
  sitting: null,
  page: 1,
};

const cover = { src: "/covers/tree.webp", width: 400, height: 600 };
const mainLink = {
  url: "https://books.example/z",
  source: "Книги",
  paid: true,
  isSearch: false,
  durationMinutes: 150,
};
const tree: HomeEntry = {
  id: 1,
  slug: "tree",
  title: "Зимняя Ёлка",
  author: "Jane Smith",
  note: "Сказка",
  kind: "audiobook",
  topic: "Сказки",
  activities: ["cook", "work"],
  sitting: "parts",
  addedOn: "2025-01-01",
  cover,
  color: "#123456",
  link: mainLink,
};

const hidden = { hiddenAt: new Date("2025-01-01"), hiddenReason: "Снято" };
const stories = { id: "stories", name: "Сказки" };
const books = { id: "books", name: "Книги" };
const rare = { id: "rare", name: "Редкости" };
const empty = { id: "empty", name: "Пустая" };
const shelf = { id: "shelf", name: "Полка" };

let db: Database;

beforeAll(async () => {
  db = await openDatabase();
  await db.insert(topics).values([
    { ...stories, position: 4 },
    { ...books, position: 2 },
    { ...rare, position: 3 },
    { ...empty, position: 0 },
    { ...shelf, position: 1 },
  ]);
  await db.insert(sources).values([
    { id: "books", name: "Книги", host: "books.example" },
    { id: "radio", name: "Радио", host: "radio.example" },
  ]);

  const record = {
    status: "published",
    topicId: stories.id,
    title: tree.title,
    author: tree.author,
    kind: tree.kind,
    sitting: tree.sitting,
    activities: tree.activities,
  } satisfies Partial<typeof entries.$inferInsert>;
  const artwork = {
    cover: "tree",
    coverWidth: cover.width,
    coverHeight: cover.height,
    color: tree.color,
  };
  const rows = await db
    .insert(entries)
    .values([
      {
        ...record,
        ...artwork,
        slug: "tree",
        note: tree.note,
        ownerPick: true,
        addedOn: tree.addedOn,
      },
      { ...record, slug: "review", status: "review", topicId: rare.id },
      { ...record, slug: "rejected", status: "rejected", topicId: rare.id },
      { ...record, slug: "hidden", topicId: rare.id },
      { ...record, slug: "unlinked", topicId: rare.id },
      { ...record, slug: "other-topic", topicId: books.id },
      { ...record, slug: "other-kind", kind: "podcast" },
      { ...record, slug: "other-sitting", sitting: null },
      { ...record, slug: "other-author", author: "John Doe" },
      { ...record, slug: "plain", title: "Елка", author: "Пётр" },
      { ...record, slug: "symbols", title: "100% a_b c\\d" },
      { ...record, slug: "similar", title: "1000 axb cd" },
      { ...record, slug: "undated", topicId: books.id },
      { ...record, slug: "recent", topicId: books.id, addedOn: "2026-01-01" },
      { ...record, ...artwork, slug: "old-cover", topicId: books.id },
      { ...record, ...artwork, slug: "first", topicId: books.id, addedOn: "2024-01-01" },
      { ...record, ...artwork, slug: "second", topicId: books.id, addedOn: "2024-01-01" },
      { ...record, ...artwork, slug: "new-cover", topicId: books.id, addedOn: "2025-01-01" },
      ...Array.from({ length: TOPIC_THRESHOLD - 7 }, (_, i) => ({
        ...record,
        slug: `book-${i}`,
        topicId: books.id,
        title: "Книга",
      })),
      ...Array.from({ length: TOPIC_THRESHOLD - 1 }, (_, i) => ({
        ...record,
        slug: `rare-${i}`,
        topicId: rare.id,
        title: "Редкость",
      })),
      ...Array.from({ length: PAGE_SIZE + 1 }, (_, i) => ({
        ...record,
        slug: `shelf-${i}`,
        topicId: shelf.id,
        title: "Полка",
      })),
    ])
    .returning({ id: entries.id, slug: entries.slug });
  const free = { access: "free", basis: "author", sourceId: "radio", position: 1 } as const;
  await db.insert(links).values([
    ...rows
      .filter(({ slug }) => slug !== "tree" && slug !== "unlinked")
      .map(({ id, slug }) => ({
        ...free,
        entryId: id,
        url: `https://radio.example/${slug}`,
        ...(slug === "hidden" ? hidden : {}),
      })),
    ...rows
      .filter(({ slug }) => slug === "rare-0")
      .map(({ id }) => ({
        ...free,
        entryId: id,
        position: 2,
        url: "https://radio.example/rare-alternate",
      })),
    { ...free, entryId: tree.id, position: 0, url: "https://radio.example/hidden-tree", ...hidden },
    { ...free, entryId: tree.id, position: 2, url: "https://radio.example/late" },
    {
      ...free,
      entryId: tree.id,
      sourceId: "books",
      url: mainLink.url,
      access: "paid",
      narrator: "Анна",
      durationMinutes: 150,
    },
    { ...free, entryId: tree.id, url: "https://radio.example/a", isSearch: true },
    { ...free, entryId: tree.id, position: 3, url: "https://radio.example/hidden-last", ...hidden },
  ]);
});

afterAll(async () => {
  await closeDatabase(db);
});

async function slugs(filters: Partial<CatalogFilters>) {
  const result = await searchCatalog(db, { ...defaults, ...filters });
  return result.entries.map((entry) => entry.slug);
}

test("каталог считает только опубликованные записи с видимой ссылкой, каждую один раз", async () => {
  const result = await searchCatalog(db, { ...defaults, topic: rare.id });
  expect(result.total).toBe(TOPIC_THRESHOLD - 1);
  expect(result.entries.map((entry) => entry.slug)).toEqual(
    Array.from({ length: TOPIC_THRESHOLD - 1 }, (_, i) => `rare-${i}`),
  );
  const storiesPage = await searchCatalog(db, { ...defaults, query: "зимняя", topic: stories.id });
  expect(storiesPage).toMatchObject({ total: 4, page: 1, pages: 1 });
  expect(storiesPage.entries).toHaveLength(4);
  expect(storiesPage.entries[0]).toEqual(tree);
  expect(storiesPage.entries[1]).toMatchObject({
    slug: "other-kind",
    cover: null,
    color: null,
    link: {
      url: "https://radio.example/other-kind",
      source: "Радио",
      paid: false,
      isSearch: false,
      durationMinutes: null,
    },
  });
});

test("все слова ищутся по частям названия и автора без учёта регистра и различия е и ё", async () => {
  expect(await slugs({ query: "mIT «ИМН» елка", topic: stories.id })).toEqual([
    "tree",
    "other-kind",
    "other-sitting",
  ]);
  expect(await slugs({ query: "ЁЛКА петр" })).toEqual(["plain"]);
  expect(await slugs({ query: "елка smith отсутствует" })).toEqual([]);
});

test("процент, подчёркивание и обратная косая черта ищутся буквально", async () => {
  for (const query of ["100%", "a_b", "c\\d"]) {
    expect(await slugs({ query })).toEqual(["symbols"]);
  }
});

test("знаки препинания без слов не ограничивают выдачу", async () => {
  const filters = { ...defaults, topic: stories.id };
  expect(await searchCatalog(db, { ...filters, query: "«!»,. (?)" })).toEqual(
    await searchCatalog(db, filters),
  );
});

test("поиск, тема, формат и время должны совпасть одновременно", async () => {
  expect(
    await slugs({ query: "зимняя smith", topic: stories.id, kind: "audiobook", sitting: "parts" }),
  ).toEqual(["tree"]);
});

test("пустая выдача возвращает первую страницу", async () => {
  expect(await searchCatalog(db, { ...defaults, topic: empty.id, page: 99 })).toEqual({
    entries: [],
    total: 0,
    page: 1,
    pages: 1,
  });
});

test("обложка важнее даты, пустая дата последняя, при равенстве первым идёт меньший id", async () => {
  expect(await slugs({ topic: books.id, query: "зимняя" })).toEqual([
    "new-cover",
    "first",
    "second",
    "old-cover",
    "recent",
    "other-topic",
    "undated",
  ]);
});

test("страницы сохраняют общий счётчик, слишком большой номер ограничен последней страницей", async () => {
  const filters = { ...defaults, topic: shelf.id };
  const first = await searchCatalog(db, filters);
  expect(first).toMatchObject({ total: PAGE_SIZE + 1, page: 1, pages: 2 });
  expect(first.entries.map((entry) => entry.slug)).toEqual(
    Array.from({ length: PAGE_SIZE }, (_, i) => `shelf-${i}`),
  );
  const last = await searchCatalog(db, { ...filters, page: 2 });
  expect(last).toMatchObject({ total: PAGE_SIZE + 1, page: 2, pages: 2 });
  expect(last.entries.map((entry) => entry.slug)).toEqual([`shelf-${PAGE_SIZE}`]);
  expect(await searchCatalog(db, { ...filters, page: 9999 })).toEqual(last);
});

test("темы идут по позиции, порог учитывает только видимые записи, выбранная тема включается всегда", async () => {
  expect(await catalogTopics(db, null)).toEqual([shelf, books]);
  expect(await catalogTopics(db, "unknown")).toEqual([shelf, books]);
  expect(await catalogTopics(db, books.id)).toEqual([shelf, books]);
  expect(await catalogTopics(db, rare.id)).toEqual([shelf, books, rare]);
  expect(await catalogTopics(db, empty.id)).toEqual([empty, shelf, books]);
});

test("карточка недоступна для неизвестного адреса, неподходящего статуса и без видимых ссылок", async () => {
  for (const slug of ["unknown", "review", "rejected", "hidden", "unlinked"]) {
    expect(await entryBySlug(db, slug)).toBeNull();
  }
});

test("карточка содержит все видимые ссылки по позиции и id с данными каждой записи", async () => {
  expect(await entryBySlug(db, tree.slug)).toEqual({
    id: tree.id,
    slug: tree.slug,
    title: tree.title,
    author: tree.author,
    note: tree.note,
    kind: tree.kind,
    topic: tree.topic,
    activities: tree.activities,
    sitting: tree.sitting,
    ownerPick: true,
    cover,
    color: tree.color,
    links: [
      { ...mainLink, narrator: "Анна" },
      {
        url: "https://radio.example/a",
        source: "Радио",
        paid: false,
        isSearch: true,
        narrator: null,
        durationMinutes: null,
      },
      {
        url: "https://radio.example/late",
        source: "Радио",
        paid: false,
        isSearch: false,
        narrator: null,
        durationMinutes: null,
      },
    ],
  });
  expect(await entryBySlug(db, "plain")).toMatchObject({
    ownerPick: false,
    cover: null,
    color: null,
  });
});

test("похожие записи исключают исходный адрес, учитывают занятие один раз и ограничены тремя", () => {
  const topic = {
    ...tree,
    id: 2,
    slug: "topic",
    kind: "podcast",
    activities: [],
  } satisfies HomeEntry;
  const kind = { ...tree, id: 3, slug: "kind", topic: "Наука", activities: [] };
  const activity = {
    ...kind,
    id: 4,
    slug: "activity",
    kind: "podcast",
    activities: tree.activities,
  } satisfies HomeEntry;
  const both = { ...kind, id: 5, slug: "both", activities: ["cook"] } satisfies HomeEntry;
  const all = [activity, kind, { ...tree }, both, topic];
  const original = structuredClone(all);
  expect(similarEntries(tree, all)).toEqual([topic, both, kind]);
  expect(all).toEqual(original);
  expect(similarEntries(tree, [activity, tree])).toEqual([activity]);
  const unrelated = { ...activity, id: 6, slug: "unrelated", activities: [] };
  expect(similarEntries(tree, [kind, unrelated, activity])).toEqual([kind, activity, unrelated]);
  const exact = { ...tree, id: 7, slug: "exact", cover: null };
  const sameTopicAndKind = { ...tree, id: 8, slug: "same", activities: [] };
  expect(similarEntries(tree, [topic, sameTopicAndKind, exact])).toEqual([
    exact,
    sameTopicAndKind,
    topic,
  ]);
  expect(similarEntries(tree, [tree])).toEqual([]);
});

test("при равных баллах порядок совпадает с каталогом, даже если совпало разное число занятий", () => {
  const first = { ...tree, id: 2, slug: "first", activities: ["cook"] } satisfies HomeEntry;
  const second = { ...tree, id: 3, slug: "second" };
  const old = { ...tree, id: 4, slug: "old", addedOn: null };
  const bare = { ...tree, id: 5, slug: "bare", cover: null, addedOn: "2026-01-01" };
  expect(similarEntries(tree, [bare, old, second, first])).toEqual([first, second, old]);
  const recent = { ...tree, id: 6, slug: "recent", addedOn: "2026-01-01" };
  expect(similarEntries(tree, [old, first, recent])).toEqual([recent, first, old]);
});
