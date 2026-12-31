import { expect, test } from "vitest";
import { isFilteredCatalog } from "@/catalog/canonical";
import { type CatalogFilters, catalogHref, parseFilters } from "@/catalog/filters";
import { entriesBySlugs, homeEntries, publishedEntries } from "@/catalog/home-entries";
import { entryBySlug, searchCatalog, similarTo } from "@/catalog/queries";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, episodes, links, sources, topics } from "@/db/schema";
import { currentTrack, initialState, reduce, type Track } from "@/player/state";
import { readPlayer } from "@/player/store";

const now = new Date("2026-01-20T12:00:00Z");

const defaults: CatalogFilters = {
  query: "",
  topic: null,
  kind: null,
  sitting: null,
  page: 1,
};

async function seed(db: Database) {
  await db.insert(topics).values({ id: "classic", name: "Классика", position: 1 });
  await db.insert(sources).values([
    { id: "librivox", name: "LibriVox", host: "librivox.org" },
    { id: "youtube", name: "YouTube", host: "youtube.com" },
    { id: "radio", name: "Радио", host: "radio.example" },
  ]);

  const rows = await db
    .insert(entries)
    .values([
      {
        slug: "book-librivox",
        status: "published",
        kind: "audiobook",
        title: "Книга LibriVox",
        author: "Автор",
        topicId: "classic",
        activities: ["cook"],
        sitting: "hour",
      },
      {
        slug: "video-book",
        status: "published",
        kind: "audiobook",
        title: "Книга YouTube",
        author: "Автор",
        topicId: "classic",
        activities: ["cook"],
        sitting: "hour",
      },
      {
        slug: "podcast-audio",
        status: "published",
        kind: "podcast",
        title: "Подкаст со звуком",
        author: "Автор",
        topicId: "classic",
        activities: ["cook"],
        sitting: "hour",
      },
      {
        slug: "book-silent",
        status: "published",
        kind: "audiobook",
        title: "Книга без звука",
        author: "Автор",
        topicId: "classic",
        activities: ["cook"],
        sitting: "hour",
      },
      {
        slug: "book-review",
        status: "published",
        kind: "audiobook",
        title: "Книга с неопубликованной главой",
        author: "Автор",
        topicId: "classic",
        activities: ["cook"],
        sitting: "hour",
      },
      {
        slug: "video-bad-key",
        status: "published",
        kind: "audiobook",
        title: "Книга с плохим ключом",
        author: "Автор",
        topicId: "classic",
        activities: ["cook"],
        sitting: "hour",
      },
      {
        slug: "podcast-silent",
        status: "published",
        kind: "podcast",
        title: "Подкаст без звука",
        author: "Автор",
        topicId: "classic",
        activities: ["cook"],
        sitting: "hour",
      },
      {
        slug: "podcast-review",
        status: "published",
        kind: "podcast",
        title: "Подкаст с неопубликованным выпуском",
        author: "Автор",
        topicId: "classic",
        activities: ["cook"],
        sitting: "hour",
      },
      {
        slug: "plain",
        status: "published",
        kind: "audiobook",
        title: "Запись без звука на сайте",
        author: "Автор",
        topicId: "classic",
        activities: ["cook"],
        sitting: "hour",
      },
    ])
    .returning({ id: entries.id, slug: entries.slug });
  const id = new Map(rows.map((row) => [row.slug, row.id]));
  const idOf = (slug: string) => {
    const value = id.get(slug);
    if (value === undefined) throw new Error(`нет записи ${slug}`);
    return value;
  };

  const link = (slug: string, sourceId: string, url: string, position = 0) => ({
    entryId: idOf(slug),
    sourceId,
    url,
    position,
    access: "free" as const,
    basis: "public_domain" as const,
  });
  await db
    .insert(links)
    .values([
      link("book-librivox", "librivox", "https://librivox.org/book"),
      link("book-silent", "librivox", "https://librivox.org/silent"),
      link("book-review", "librivox", "https://librivox.org/review"),
      link("video-book", "youtube", "https://www.youtube.com/watch?v=e2eVideo001"),
      link("video-bad-key", "youtube", "https://www.youtube.com/watch?v=short"),
      link("podcast-audio", "radio", "https://radio.example/podcast-audio"),
      link("podcast-silent", "radio", "https://radio.example/podcast-silent"),
      link("podcast-review", "radio", "https://radio.example/podcast-review"),
      link("plain", "radio", "https://radio.example/plain"),
    ]);

  const episode = (
    slug: string,
    key: string,
    url: string,
    audioUrl: string | null,
    status: "published" | "review" = "published",
  ) => ({
    entryId: idOf(slug),
    key,
    title: `Выпуск ${key}`,
    publishedAt: now,
    durationSeconds: 600,
    url,
    audioUrl,
    status,
  });
  await db
    .insert(episodes)
    .values([
      episode(
        "book-librivox",
        "chapter-1",
        "https://librivox.org/book",
        "https://media.example/book-1.mp3",
      ),
      episode("book-silent", "chapter-1", "https://librivox.org/silent", null),
      episode(
        "book-review",
        "chapter-1",
        "https://librivox.org/review",
        "https://media.example/review-1.mp3",
        "review",
      ),
      episode("video-book", "e2eVideo001", "https://www.youtube.com/watch?v=e2eVideo001", null),
      episode("video-bad-key", "short", "https://www.youtube.com/watch?v=short", null),
      episode(
        "podcast-audio",
        "ep-1",
        "https://radio.example/podcast-audio/1",
        "https://media.example/podcast-1.mp3",
      ),
      episode("podcast-silent", "ep-1", "https://radio.example/podcast-silent/1", null),
      episode(
        "podcast-review",
        "ep-1",
        "https://radio.example/podcast-review/1",
        "https://media.example/podcast-review-1.mp3",
        "review",
      ),
    ]);
}

async function withDb(run: (db: Database) => Promise<void>): Promise<void> {
  const db = await openDatabase();
  try {
    await run(db);
  } finally {
    await closeDatabase(db);
  }
}

const PLAYABLE = ["book-librivox", "podcast-audio"];

test("правило «можно слушать здесь» срабатывает для LibriVox и подкаста, но не для YouTube", async () => {
  await withDb(async (db) => {
    await seed(db);
    const list = await homeEntries(db);
    const playable = list.filter((entry) => entry.playable === true).map((entry) => entry.slug);
    expect(playable).toEqual(PLAYABLE);
    for (const entry of list) {
      expect(entry.playable, entry.slug).toBe(PLAYABLE.includes(entry.slug) ? true : undefined);
    }
  });
});

test("запись без звука, без аудио в выпуске, с неопубликованным выпуском и YouTube не слушается здесь", async () => {
  await withDb(async (db) => {
    await seed(db);
    for (const slug of ["book-silent", "book-review", "video-book", "video-bad-key", "plain"]) {
      expect((await entryBySlug(db, slug))?.playable, slug).toBeUndefined();
    }
    expect((await entryBySlug(db, "podcast-silent"))?.playable).toBeUndefined();
    expect((await entryBySlug(db, "podcast-review"))?.playable).toBeUndefined();
    for (const slug of PLAYABLE) {
      expect((await entryBySlug(db, slug))?.playable, slug).toBe(true);
    }
  });
});

test("флаг слушать здесь есть в каталоге, похожих записях и /api/entries", async () => {
  await withDb(async (db) => {
    await seed(db);
    const catalog = await searchCatalog(db, defaults);
    expect(catalog.entries.map((entry) => [entry.slug, entry.playable ?? false])).toEqual(
      expect.arrayContaining(PLAYABLE.map((slug) => [slug, true])),
    );
    expect(catalog.entries.find((entry) => entry.slug === "plain")?.playable).toBeUndefined();

    const bySlug = await entriesBySlugs(db, ["plain", "podcast-audio", "video-book"]);
    expect(bySlug.map((entry) => [entry.slug, entry.playable ?? false])).toEqual([
      ["plain", false],
      ["podcast-audio", true],
      ["video-book", false],
    ]);

    const base = await entryBySlug(db, "plain");
    if (base === null) throw new Error("нет записи plain");
    const similar = await similarTo(db, base);
    expect(similar.map((entry) => [entry.slug, entry.playable ?? false])).toEqual([
      ["book-librivox", true],
      ["video-book", false],
      ["book-silent", false],
    ]);
  });
});

test("фильтр каталога здесь=1 оставляет только записи, которые слушаются на сайте", async () => {
  await withDb(async (db) => {
    await seed(db);
    const all = await searchCatalog(db, defaults);
    expect(all.total).toBe(9);
    const here = await searchCatalog(db, { ...defaults, here: true });
    expect(here.total).toBe(2);
    expect(here.entries.map((entry) => entry.slug)).toEqual(PLAYABLE);
    expect(here.entries.every((entry) => entry.playable === true)).toBe(true);
    expect(await entriesBySlugs(db, ["book-librivox", "plain"])).toHaveLength(2);
    const published = await publishedEntries(db);
    expect(published.filter((entry) => entry.playable === true).map((entry) => entry.slug)).toEqual(
      PLAYABLE,
    );
  });
});

test("адрес каталога хранит здесь=1, сбрасывает и считает фильтром", () => {
  const filters = parseFilters({ here: "1" });
  expect(filters).toEqual({ ...defaults, here: true });
  expect(isFilteredCatalog(filters)).toBe(true);
  expect(catalogHref(filters)).toBe("/catalog?here=1");
  expect(catalogHref({ ...filters, topic: "art", page: 2 })).toBe(
    "/catalog?topic=art&here=1&page=2",
  );
  expect(parseFilters({ here: "0" }).here).toBeUndefined();
  expect(parseFilters({}).here).toBeUndefined();
  expect(isFilteredCatalog(parseFilters({}))).toBe(false);
});

test("старая видеозапись с videoId игнорируется плеером и не играется как аудио", () => {
  const video: Track = {
    id: 1,
    slug: "video",
    show: "Канал",
    title: "Видео",
    audioUrl: "https://www.youtube.com/watch?v=e2eVideo001",
    pageUrl: "https://www.youtube.com/watch?v=e2eVideo001",
    durationSeconds: null,
    videoId: "e2eVideo001",
  };
  const audio: Track = {
    id: 2,
    slug: "audio",
    show: "Шоу",
    title: "Выпуск",
    audioUrl: "https://media.example/audio.mp3",
    pageUrl: "https://media.example/audio",
    durationSeconds: 600,
  };

  expect(reduce(initialState, { type: "open", queue: [video], index: 0, position: 0 })).toBe(
    initialState,
  );
  expect(currentTrack({ ...initialState, status: "playing", queue: [video], index: 0 })).toBeNull();

  const mixed = reduce(initialState, {
    type: "open",
    queue: [video, audio],
    index: 1,
    position: 10,
  });
  expect(mixed.queue).toEqual([audio]);
  expect(currentTrack(mixed)).toEqual(audio);
  expect(mixed.status).toBe("loading");

  const stored = readPlayer({
    getItem: () =>
      JSON.stringify({
        speed: 1,
        positions: {
          "1": { at: 42, savedAt: 1, videoId: "e2eVideo001" },
          "2": { at: 30, savedAt: 2 },
        },
      }),
    setItem: () => undefined,
  });
  expect(stored.positions).toEqual({ "2": { at: 30, savedAt: 2 } });
});
