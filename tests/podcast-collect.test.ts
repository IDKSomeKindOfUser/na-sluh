import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, episodes, topics } from "@/db/schema";
import { collectFeeds, type FetchFeed } from "@/podcasts/collect";

const now = new Date("2026-02-01T12:00:00Z");

interface EntrySpec {
  slug: string;
  title: string;
  kind?: "podcast" | "audiobook";
  status?: "published" | "review" | "rejected";
}

function entryRow(spec: EntrySpec): typeof entries.$inferInsert {
  const { slug, title, kind = "podcast", status = "published" } = spec;
  return {
    slug,
    title,
    kind,
    status,
    author: "Автор",
    topicId: "shows",
    activities: ["work"],
  };
}

async function withEntries(
  specs: EntrySpec[],
  run: (db: Database, ids: Map<string, number>) => Promise<void>,
): Promise<void> {
  const db = await openDatabase();
  try {
    await db.insert(topics).values({ id: "shows", name: "Подкасты", position: 1 });
    const rows = await db
      .insert(entries)
      .values(specs.map(entryRow))
      .returning({ id: entries.id, slug: entries.slug });
    const ids = new Map(rows.map((row) => [row.slug, row.id]));
    await run(db, ids);
  } finally {
    await closeDatabase(db);
  }
}

function entryId(ids: Map<string, number>, slug: string): number {
  const value = ids.get(slug);
  if (value === undefined) throw new Error(`нет записи ${slug}`);
  return value;
}

interface ItemFields {
  title?: string;
  guid?: string;
  link?: string;
  pubDate?: string;
  duration?: string;
}

function rss(...items: string[]): string {
  return `<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>${items.join("")}</channel></rss>`;
}

function item({ title, guid, link, pubDate, duration }: ItemFields = {}): string {
  const parts: string[] = [];
  if (title !== undefined) parts.push(`<title>${title}</title>`);
  if (guid !== undefined) parts.push(`<guid>${guid}</guid>`);
  if (link !== undefined) parts.push(`<link>${link}</link>`);
  if (pubDate !== undefined) parts.push(`<pubDate>${pubDate}</pubDate>`);
  if (duration !== undefined) parts.push(`<itunes:duration>${duration}</itunes:duration>`);
  return `<item>${parts.join("")}</item>`;
}

function episode(guid: string, title: string, fields: Partial<ItemFields> = {}): string {
  return item({
    title,
    guid,
    link: `https://example.org/${guid}`,
    pubDate: "20 Jan 2026 12:00:00 GMT",
    duration: "600",
    ...fields,
  });
}

function routes(responses: Record<string, string | Error>): FetchFeed {
  return async (url) => {
    const response = responses[url];
    if (response instanceof Error) throw response;
    if (response === undefined) throw new Error(`неизвестная лента ${url}`);
    return response;
  };
}

function savedEpisodes(db: Database, entry: number) {
  return db
    .select({
      key: episodes.key,
      title: episodes.title,
      publishedAt: episodes.publishedAt,
      durationSeconds: episodes.durationSeconds,
      url: episodes.url,
      status: episodes.status,
      reason: episodes.reason,
    })
    .from(episodes)
    .where(eq(episodes.entryId, entry))
    .orderBy(episodes.key);
}

test("новые выпуски сохраняются со статусом и причиной, отчёт считает добавленные, проверку и пропуски", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const feed = rss(
      episode("ep-1", "Выпуск 1", { pubDate: "20 Jan 2026 12:00:00 GMT" }),
      episode("ep-2", "Трейлер", { pubDate: "19 Jan 2026 12:00:00 GMT" }),
      episode("ep-3", "Без HTTPS", {
        link: "http://example.org/ep-3",
        pubDate: "18 Jan 2026 12:00:00 GMT",
      }),
    );
    const fetchFeed = routes({ "https://feeds.example/show": feed });
    const feeds = [{ slug: "show", url: "https://feeds.example/show" }];

    const reports = await collectFeeds(db, feeds, fetchFeed, now);

    expect(reports).toEqual([{ slug: "show", added: 1, review: 1, updated: 0, skipped: 1 }]);
    const rows = await savedEpisodes(db, entryId(ids, "show"));
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        {
          key: "ep-1",
          title: "Выпуск 1",
          publishedAt: new Date("2026-01-20T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/ep-1",
          status: "published",
          reason: null,
        },
        {
          key: "ep-2",
          title: "Трейлер",
          publishedAt: new Date("2026-01-19T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/ep-2",
          status: "review",
          reason: "trailer",
        },
      ]),
    );
  });
});

test("повторный запуск с теми же лентами ничего не добавляет и не обновляет", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const feed = rss(
      episode("ep-1", "Выпуск 1"),
      episode("ep-2", "Без даты", { pubDate: undefined }),
    );
    const feeds = [{ slug: "show", url: "https://feeds.example/show" }];
    const fetchFeed = routes({ "https://feeds.example/show": feed });

    expect(await collectFeeds(db, feeds, fetchFeed, now)).toEqual([
      { slug: "show", added: 1, review: 1, updated: 0, skipped: 0 },
    ]);
    const before = await savedEpisodes(db, entryId(ids, "show"));
    expect(await collectFeeds(db, feeds, fetchFeed, now)).toEqual([
      { slug: "show", added: 0, review: 0, updated: 0, skipped: 0 },
    ]);
    expect(await savedEpisodes(db, entryId(ids, "show"))).toEqual(before);
  });
});

test("изменение заголовка известного выпуска обновляет его и не меняет статус", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const feeds = [{ slug: "show", url: "https://feeds.example/show" }];
    let feed = rss(
      episode("ep-1", "Старый заголовок", { pubDate: "20 Jan 2026 12:00:00 GMT" }),
      episode("ep-2", "Трейлер", { pubDate: "19 Jan 2026 12:00:00 GMT" }),
    );
    const fetchFeed: FetchFeed = async () => feed;

    expect(await collectFeeds(db, feeds, fetchFeed, now)).toEqual([
      { slug: "show", added: 1, review: 1, updated: 0, skipped: 0 },
    ]);
    feed = rss(
      episode("ep-1", "Новый заголовок", { pubDate: "20 Jan 2026 12:00:00 GMT" }),
      episode("ep-2", "Новое название", { pubDate: "19 Jan 2026 12:00:00 GMT" }),
    );
    expect(await collectFeeds(db, feeds, fetchFeed, now)).toEqual([
      { slug: "show", added: 0, review: 0, updated: 2, skipped: 0 },
    ]);

    const rows = await savedEpisodes(db, entryId(ids, "show"));
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "ep-1", title: "Новый заголовок", status: "published" }),
        expect.objectContaining({ key: "ep-2", title: "Новое название", status: "review" }),
      ]),
    );
  });
});

test("отклонённый выпуск остаётся отклонённым и не добавляется снова", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const entry = entryId(ids, "show");
    await db.insert(episodes).values({
      entryId: entry,
      key: "ep-rejected",
      title: "Отклонённый выпуск",
      publishedAt: new Date("2026-01-15T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/ep-rejected",
      status: "rejected",
      reason: "trailer",
    });
    const feed = rss(
      episode("ep-rejected", "Отклонённый выпуск", { pubDate: "15 Jan 2026 12:00:00 GMT" }),
    );

    const reports = await collectFeeds(
      db,
      [{ slug: "show", url: "https://feeds.example/show" }],
      routes({ "https://feeds.example/show": feed }),
      now,
    );

    expect(reports).toEqual([{ slug: "show", added: 0, review: 0, updated: 0, skipped: 0 }]);
    expect(await savedEpisodes(db, entry)).toEqual([
      {
        key: "ep-rejected",
        title: "Отклонённый выпуск",
        publishedAt: new Date("2026-01-15T12:00:00Z"),
        durationSeconds: 600,
        url: "https://example.org/ep-rejected",
        status: "rejected",
        reason: "trailer",
      },
    ]);
  });
});

test("сбой одной ленты не мешает сохранить остальные", async () => {
  await withEntries(
    [
      { slug: "throws", title: "Падает" },
      { slug: "broken", title: "Битая" },
      { slug: "good", title: "Хорошая" },
    ],
    async (db, ids) => {
      const feeds = [
        { slug: "throws", url: "https://feeds.example/throws" },
        { slug: "broken", url: "https://feeds.example/broken" },
        { slug: "good", url: "https://feeds.example/good" },
      ];
      const fetchFeed = routes({
        "https://feeds.example/throws": new Error("сеть недоступна"),
        "https://feeds.example/broken": '<rss version="2.0"><channel><item><title>Обрыв',
        "https://feeds.example/good": rss(episode("good-1", "Хороший выпуск")),
      });

      const reports = await collectFeeds(db, feeds, fetchFeed, now);

      expect(reports).toHaveLength(3);
      expect(reports[0]).toEqual({
        slug: "throws",
        error: expect.stringMatching(/\S/),
      });
      expect(reports[1]).toEqual({
        slug: "broken",
        error: expect.stringMatching(/\S/),
      });
      expect(reports[2]).toEqual({
        slug: "good",
        added: 1,
        review: 0,
        updated: 0,
        skipped: 0,
      });
      const rows = await db
        .select({ entryId: episodes.entryId, key: episodes.key, title: episodes.title })
        .from(episodes);
      expect(rows).toEqual([
        { entryId: entryId(ids, "good"), key: "good-1", title: "Хороший выпуск" },
      ]);
    },
  );
});

test("неизвестная запись и не-подкаст дают ошибку и ничего не сохраняют", async () => {
  await withEntries([{ slug: "book", title: "Книга", kind: "audiobook" }], async (db) => {
    const feed = rss(episode("ep-1", "Выпуск"));
    const feeds = [
      { slug: "missing", url: "https://feeds.example/missing" },
      { slug: "book", url: "https://feeds.example/book" },
    ];
    const fetchFeed = routes({
      "https://feeds.example/missing": feed,
      "https://feeds.example/book": feed,
    });

    const reports = await collectFeeds(db, feeds, fetchFeed, now);

    expect(reports).toEqual([
      { slug: "missing", error: expect.stringMatching(/\S/) },
      { slug: "book", error: expect.stringMatching(/\S/) },
    ]);
    expect(await db.select().from(episodes)).toEqual([]);
  });
});

test("запись на проверке всё равно собирает выпуски", async () => {
  await withEntries([{ slug: "show", title: "Шоу", status: "review" }], async (db, ids) => {
    const feed = rss(episode("ep-1", "Выпуск 1"));

    const reports = await collectFeeds(
      db,
      [{ slug: "show", url: "https://feeds.example/show" }],
      routes({ "https://feeds.example/show": feed }),
      now,
    );

    expect(reports).toEqual([{ slug: "show", added: 1, review: 0, updated: 0, skipped: 0 }]);
    expect(await savedEpisodes(db, entryId(ids, "show"))).toEqual([
      {
        key: "ep-1",
        title: "Выпуск 1",
        publishedAt: new Date("2026-01-20T12:00:00Z"),
        durationSeconds: 600,
        url: "https://example.org/ep-1",
        status: "published",
        reason: null,
      },
    ]);
  });
});

test("отчёты идут в порядке переданных лент", async () => {
  await withEntries(
    [
      { slug: "zebra", title: "Зебра" },
      { slug: "alpha", title: "Альфа" },
      { slug: "middle", title: "Середина" },
    ],
    async (db) => {
      const feeds = [
        { slug: "zebra", url: "https://feeds.example/zebra" },
        { slug: "alpha", url: "https://feeds.example/alpha" },
        { slug: "middle", url: "https://feeds.example/middle" },
      ];
      const delays: Record<string, number> = {
        "https://feeds.example/zebra": 20,
        "https://feeds.example/alpha": 10,
        "https://feeds.example/middle": 0,
      };
      const bodies: Record<string, string> = {
        "https://feeds.example/zebra": rss(episode("zebra-1", "Выпуск 1")),
        "https://feeds.example/middle": rss(episode("middle-1", "Выпуск 3")),
      };
      const fetchFeed: FetchFeed = async (url) => {
        await new Promise((resolve) => setTimeout(resolve, delays[url] ?? 0));
        if (url === "https://feeds.example/alpha") throw new Error("сеть недоступна");
        const body = bodies[url];
        if (body === undefined) throw new Error(`неизвестная лента ${url}`);
        return body;
      };

      const reports = await collectFeeds(db, feeds, fetchFeed, now);

      expect(reports.map((report) => report.slug)).toEqual(["zebra", "alpha", "middle"]);
      expect(reports[0]).toEqual({
        slug: "zebra",
        added: 1,
        review: 0,
        updated: 0,
        skipped: 0,
      });
      expect(reports[1]).toEqual({
        slug: "alpha",
        error: expect.stringMatching(/\S/),
      });
      expect(reports[2]).toEqual({
        slug: "middle",
        added: 1,
        review: 0,
        updated: 0,
        skipped: 0,
      });
    },
  );
});
