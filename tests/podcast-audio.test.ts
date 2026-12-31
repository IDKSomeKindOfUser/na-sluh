import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, episodes, topics } from "@/db/schema";
import { collectFeeds, type FetchFeed } from "@/podcasts/collect";
import type { FeedItem } from "@/podcasts/feed";
import { parseFeed } from "@/podcasts/feed";
import { type KnownEpisode, planSave } from "@/podcasts/plan";
import { latestEpisodes } from "@/podcasts/queries";

const now = new Date("2026-02-01T12:00:00Z");

function rss(...items: string[]) {
  return `<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
    <channel>${items.map((body) => `<item>${body}</item>`).join("")}</channel>
  </rss>`;
}

test("адрес аудио из enclosure сохраняется, url, key и skipped не меняются", () => {
  const { items, skipped } = parseFeed(
    rss(
      '<title>Первый</title><guid>выпуск 1</guid><link>https://example.org/show/1</link><enclosure url="  https://Example.ORG/Audio/Episode 1.mp3  " type="audio/mpeg"/>',
    ),
  );
  expect(skipped).toBe(0);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    key: "выпуск 1",
    url: "https://example.org/show/1",
    audioUrl: "https://example.org/Audio/Episode%201.mp3",
  });
});

test("сущность &amp; в адресе аудио раскрывается и не портит адрес выпуска", () => {
  const { items, skipped } = parseFeed(
    rss(
      '<title>А &amp; Б</title><guid>ep-1</guid><link>https://example.org/show/1?x=1&amp;y=2</link><enclosure url="https://media.example.org/ep.mp3?x=1&amp;y=2" type="audio/mpeg"/>',
    ),
  );
  expect(skipped).toBe(0);
  expect(items[0]).toMatchObject({
    key: "ep-1",
    url: "https://example.org/show/1?x=1&y=2",
    audioUrl: "https://media.example.org/ep.mp3?x=1&y=2",
  });
});

test("без enclosure или с неподходящим адресом audioUrl отсутствует", () => {
  const { items, skipped } = parseFeed(
    rss(
      "<title>Без файла</title><link>https://example.org/1</link>",
      '<title>HTTP</title><link>https://example.org/2</link><enclosure url="http://example.org/2.mp3" type="audio/mpeg"/>',
      '<title>Не адрес</title><link>https://example.org/3</link><enclosure url="не адрес" type="audio/mpeg"/>',
      '<title>С файлом</title><link>https://example.org/4</link><enclosure url="https://example.org/4.mp3" type="audio/mpeg"/>',
    ),
  );
  expect(skipped).toBe(0);
  const byTitle = new Map(items.map((item) => [item.title, item]));
  expect([...byTitle.keys()].sort()).toEqual(["HTTP", "Без файла", "Не адрес", "С файлом"]);
  expect(byTitle.get("С файлом")?.audioUrl).toBe("https://example.org/4.mp3");
  expect(byTitle.get("Без файла")?.audioUrl).toBeUndefined();
  expect(byTitle.get("HTTP")?.audioUrl).toBeUndefined();
  expect(byTitle.get("Не адрес")?.audioUrl).toBeUndefined();
  expect(items.map((item) => item.url)).toEqual(
    expect.arrayContaining([
      "https://example.org/1",
      "https://example.org/2",
      "https://example.org/3",
      "https://example.org/4",
    ]),
  );
});

test("поле type: без type, пустое и application/octet-stream принимаются, video отклоняется", () => {
  const accepted = [
    '<enclosure url="https://example.org/a.mp3"/>',
    '<enclosure url="https://example.org/a.mp3" type=""/>',
    '<enclosure url="https://example.org/a.mp3" type="application/octet-stream"/>',
    '<enclosure url="https://example.org/a.mp3" type="audio/mpeg"/>',
  ];
  for (const enclosure of accepted) {
    const { items, skipped } = parseFeed(
      rss(`<title>Выпуск</title><link>https://example.org/1</link>${enclosure}`),
    );
    expect(skipped, enclosure).toBe(0);
    expect({ enclosure, audioUrl: items[0]?.audioUrl, url: items[0]?.url }).toEqual({
      enclosure,
      audioUrl: "https://example.org/a.mp3",
      url: "https://example.org/1",
    });
  }
  const rejected = [
    '<enclosure url="https://example.org/v.mp4" type="video/mp4"/>',
    '<enclosure url="https://example.org/v.mp4" type="VIDEO/MP4"/>',
    '<enclosure url="https://example.org/v.mp4" type="Video/QuickTime"/>',
  ];
  for (const enclosure of rejected) {
    const { items, skipped } = parseFeed(
      rss(`<title>Выпуск</title><link>https://example.org/1</link>${enclosure}`),
    );
    expect(skipped, enclosure).toBe(0);
    expect({ enclosure, audioUrl: items[0]?.audioUrl, url: items[0]?.url }).toEqual({
      enclosure,
      audioUrl: undefined,
      url: "https://example.org/1",
    });
  }
  const onlyVideo = parseFeed(
    rss('<title>Видео</title><enclosure url="https://example.org/v.mp4" type="video/mp4"/>'),
  );
  expect(onlyVideo.skipped).toBe(0);
  expect(onlyVideo.items[0]).toMatchObject({
    key: "https://example.org/v.mp4",
    url: "https://example.org/v.mp4",
  });
  expect(onlyVideo.items[0]?.audioUrl).toBeUndefined();
});

test("два enclosure в одном выпуске: побеждает первый подходящий", () => {
  const cases: { enclosures: string[]; expected: string }[] = [
    {
      enclosures: [
        '<enclosure url="https://example.org/1.mp3" type="audio/mpeg"/>',
        '<enclosure url="https://example.org/2.mp3" type="audio/mpeg"/>',
      ],
      expected: "https://example.org/1.mp3",
    },
    {
      enclosures: [
        '<enclosure url="https://example.org/v.mp4" type="video/mp4"/>',
        '<enclosure url="https://example.org/audio.mp3" type="audio/mpeg"/>',
      ],
      expected: "https://example.org/audio.mp3",
    },
    {
      enclosures: [
        '<enclosure url="http://example.org/old.mp3" type="audio/mpeg"/>',
        '<enclosure url="https://example.org/new.mp3" type="audio/mpeg"/>',
      ],
      expected: "https://example.org/new.mp3",
    },
    {
      enclosures: [
        '<enclosure url="https://example.org/audio.mp3" type="audio/mpeg"/>',
        '<enclosure url="https://example.org/v.mp4" type="video/mp4"/>',
      ],
      expected: "https://example.org/audio.mp3",
    },
  ];
  for (const { enclosures, expected } of cases) {
    const { items, skipped } = parseFeed(
      rss(
        `<title>Выпуск</title><guid>ep-1</guid><link>https://example.org/1</link>${enclosures.join("")}`,
      ),
    );
    expect(skipped, enclosures.join("")).toBe(0);
    expect({ enclosures, audioUrl: items[0]?.audioUrl }).toEqual({
      enclosures,
      audioUrl: expected,
    });
  }
});

function episode(number: number, changes: Partial<FeedItem> = {}): FeedItem {
  return {
    key: String(number),
    title: `Выпуск ${number}`,
    publishedAt: new Date("2026-01-01T12:00:00Z"),
    durationSeconds: 600,
    url: `https://example.org/${number}`,
    episodeType: "full",
    ...changes,
  };
}

function known(
  id: number,
  { key, title, publishedAt, durationSeconds, url }: FeedItem,
  audioUrl: string | null = null,
): KnownEpisode {
  return { id, key, title, publishedAt, durationSeconds, url, audioUrl };
}

test("новый выпуск из ленты попадает во вставку с адресом аудио", () => {
  const parsed = parseFeed(
    rss(
      '<title>Выпуск 1</title><guid>1</guid><link>https://example.org/1</link><pubDate>20 Jan 2026 12:00:00 GMT</pubDate><enclosure url="https://example.org/1.mp3" type="audio/mpeg"/>',
      "<title>Выпуск 2</title><guid>2</guid><link>https://example.org/2</link><pubDate>19 Jan 2026 12:00:00 GMT</pubDate>",
    ),
  );
  expect(parsed.skipped).toBe(0);
  const { insert, update } = planSave([], parsed.items, now);
  expect(update).toEqual([]);
  expect(insert).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        key: "1",
        audioUrl: "https://example.org/1.mp3",
        status: "published",
        reason: null,
      }),
      expect.objectContaining({ key: "2", status: "published", reason: null }),
    ]),
  );
  expect(insert.find((item) => item.key === "1")?.audioUrl).toBe("https://example.org/1.mp3");
  expect(insert.find((item) => item.key === "2")?.audioUrl).toBeUndefined();
});

test("сохранённый выпуск без адреса получает адрес из ленты", () => {
  const saved = known(42, episode(1), null);
  const item = episode(1, { audioUrl: "https://example.org/1.mp3" });
  expect(planSave([saved], [item], now)).toEqual({
    insert: [],
    update: [{ ...known(42, item), audioUrl: "https://example.org/1.mp3" }],
  });
  const noAudio = episode(1);
  expect(planSave([saved], [noAudio], now)).toEqual({ insert: [], update: [] });
});

test("тот же адрес аудио не обновляет выпуск, а новый адрес обновляет", () => {
  const item = episode(1, { audioUrl: "https://example.org/1.mp3" });
  const saved = known(42, item, "https://example.org/1.mp3");
  expect(planSave([saved], [item], now)).toEqual({ insert: [], update: [] });
  const changed = "https://cdn.example.org/1.mp3";
  const next = episode(1, { audioUrl: changed });
  const { update } = planSave([saved], [next], now);
  expect(update).toHaveLength(1);
  expect(update[0]).toMatchObject({ id: 42, audioUrl: changed });
});

test("пропавший из ленты адрес очищает сохранённый выпуск", () => {
  const saved = known(42, episode(1), "https://example.org/1.mp3");
  const item = episode(1);
  const { update } = planSave([saved], [item], now);
  expect(update).toHaveLength(1);
  expect(update[0]).toMatchObject({ id: 42, title: item.title, url: item.url });
  expect(update[0]?.audioUrl ?? null).toBeNull();
});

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
  audio?: string;
}

function item({ title, guid, link, pubDate, duration, audio }: ItemFields = {}): string {
  const parts: string[] = [];
  if (title !== undefined) parts.push(`<title>${title}</title>`);
  if (guid !== undefined) parts.push(`<guid>${guid}</guid>`);
  if (link !== undefined) parts.push(`<link>${link}</link>`);
  if (pubDate !== undefined) parts.push(`<pubDate>${pubDate}</pubDate>`);
  if (duration !== undefined) parts.push(`<itunes:duration>${duration}</itunes:duration>`);
  if (audio !== undefined) parts.push(`<enclosure url="${audio}" type="audio/mpeg"/>`);
  return parts.join("");
}

function feedEpisode(guid: string, title: string, fields: Partial<ItemFields> = {}): string {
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

async function savedEpisodes(db: Database, entry: number) {
  const rows = await db
    .select()
    .from(episodes)
    .where(eq(episodes.entryId, entry))
    .orderBy(episodes.key);
  return rows.map((row) => ({
    key: row.key,
    title: row.title,
    publishedAt: row.publishedAt,
    durationSeconds: row.durationSeconds,
    url: row.url,
    audioUrl: row.audioUrl,
    status: row.status,
    reason: row.reason,
  }));
}

test("сбор записывает адрес аудио нового выпуска", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const feed = rss(
      feedEpisode("ep-1", "Выпуск 1", { audio: "https://media.example.org/ep-1.mp3" }),
      feedEpisode("ep-2", "Без файла"),
    );
    const reports = await collectFeeds(
      db,
      [{ slug: "show", url: "https://feeds.example/show" }],
      routes({ "https://feeds.example/show": feed }),
      now,
    );
    expect(reports).toEqual([{ slug: "show", added: 2, review: 0, updated: 0, skipped: 0 }]);
    const rows = await savedEpisodes(db, entryId(ids, "show"));
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "ep-1", audioUrl: "https://media.example.org/ep-1.mp3" }),
        expect.objectContaining({ key: "ep-2", audioUrl: null }),
      ]),
    );
  });
});

test("следующий сбор заполняет адрес уже сохранённого выпуска и сохраняет статус и причину", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const entry = entryId(ids, "show");
    await db.insert(episodes).values({
      entryId: entry,
      key: "ep-1",
      title: "Выпуск 1",
      publishedAt: new Date("2026-01-20T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/ep-1",
      status: "review",
      reason: "trailer",
    });
    const feed = rss(
      feedEpisode("ep-1", "Выпуск 1", { audio: "https://media.example.org/ep-1.mp3" }),
    );
    const reports = await collectFeeds(
      db,
      [{ slug: "show", url: "https://feeds.example/show" }],
      routes({ "https://feeds.example/show": feed }),
      now,
    );
    expect(reports).toEqual([{ slug: "show", added: 0, review: 0, updated: 1, skipped: 0 }]);
    expect(await savedEpisodes(db, entry)).toEqual([
      {
        key: "ep-1",
        title: "Выпуск 1",
        publishedAt: new Date("2026-01-20T12:00:00Z"),
        durationSeconds: 600,
        url: "https://example.org/ep-1",
        audioUrl: "https://media.example.org/ep-1.mp3",
        status: "review",
        reason: "trailer",
      },
    ]);
  });
});

test("сбор очищает адрес, если лента его больше не даёт, и сохраняет статус и причину", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const entry = entryId(ids, "show");
    await db.insert(episodes).values({
      entryId: entry,
      key: "ep-1",
      title: "Выпуск 1",
      publishedAt: new Date("2026-01-20T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/ep-1",
      audioUrl: "https://media.example.org/ep-1.mp3",
      status: "review",
      reason: "trailer",
    });
    const feed = rss(feedEpisode("ep-1", "Выпуск 1"));
    const reports = await collectFeeds(
      db,
      [{ slug: "show", url: "https://feeds.example/show" }],
      routes({ "https://feeds.example/show": feed }),
      now,
    );
    expect(reports).toEqual([{ slug: "show", added: 0, review: 0, updated: 1, skipped: 0 }]);
    expect(await savedEpisodes(db, entry)).toEqual([
      {
        key: "ep-1",
        title: "Выпуск 1",
        publishedAt: new Date("2026-01-20T12:00:00Z"),
        durationSeconds: 600,
        url: "https://example.org/ep-1",
        audioUrl: null,
        status: "review",
        reason: "trailer",
      },
    ]);
  });
});

test("повторный сбор той же ленты с адресом аудио сообщает updated: 0 и не меняет строки", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const feed = rss(
      feedEpisode("ep-1", "Выпуск 1", { audio: "https://media.example.org/ep-1.mp3" }),
      feedEpisode("ep-2", "Выпуск 2", { audio: "https://media.example.org/ep-2.mp3" }),
    );
    const feeds = [{ slug: "show", url: "https://feeds.example/show" }];
    const fetchFeed = routes({ "https://feeds.example/show": feed });
    expect(await collectFeeds(db, feeds, fetchFeed, now)).toEqual([
      { slug: "show", added: 2, review: 0, updated: 0, skipped: 0 },
    ]);
    const before = await savedEpisodes(db, entryId(ids, "show"));
    expect(before.map((row) => ({ key: row.key, audioUrl: row.audioUrl }))).toEqual([
      { key: "ep-1", audioUrl: "https://media.example.org/ep-1.mp3" },
      { key: "ep-2", audioUrl: "https://media.example.org/ep-2.mp3" },
    ]);
    expect(await collectFeeds(db, feeds, fetchFeed, now)).toEqual([
      { slug: "show", added: 0, review: 0, updated: 0, skipped: 0 },
    ]);
    expect(await savedEpisodes(db, entryId(ids, "show"))).toEqual(before);
  });
});

test("колонка audio_url принимает только https-адрес", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const entry = entryId(ids, "show");
    const base: typeof episodes.$inferInsert = {
      entryId: entry,
      key: "ep-1",
      title: "Выпуск 1",
      publishedAt: new Date("2026-01-20T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/ep-1",
      status: "published",
    };
    await expect(
      db.insert(episodes).values({ ...base, audioUrl: "http://media.example.org/ep-1.mp3" }),
    ).rejects.toThrow();
    await db.insert(episodes).values({ ...base, audioUrl: "https://media.example.org/ep-1.mp3" });
    expect(await savedEpisodes(db, entry)).toEqual([
      expect.objectContaining({ key: "ep-1", audioUrl: "https://media.example.org/ep-1.mp3" }),
    ]);
  });
});

test("latestEpisodes возвращает audioUrl строкой или null", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const entry = entryId(ids, "show");
    const rows = await db
      .insert(episodes)
      .values([
        {
          entryId: entry,
          key: "ep-2",
          title: "С аудио",
          publishedAt: new Date("2026-01-02T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/ep-2",
          audioUrl: "https://media.example.org/ep-2.mp3",
          status: "published",
        },
        {
          entryId: entry,
          key: "ep-1",
          title: "Без аудио",
          publishedAt: new Date("2026-01-01T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/ep-1",
          status: "published",
        },
      ])
      .returning({ id: episodes.id, key: episodes.key });
    const byKey = new Map(rows.map((row) => [row.key, row.id]));
    expect(await latestEpisodes(db, "show")).toEqual([
      {
        id: entryId(byKey, "ep-2"),
        title: "С аудио",
        publishedAt: new Date("2026-01-02T12:00:00Z"),
        durationSeconds: 600,
        url: "https://example.org/ep-2",
        audioUrl: "https://media.example.org/ep-2.mp3",
      },
      {
        id: entryId(byKey, "ep-1"),
        title: "Без аудио",
        publishedAt: new Date("2026-01-01T12:00:00Z"),
        durationSeconds: 600,
        url: "https://example.org/ep-1",
        audioUrl: null,
      },
    ]);
  });
});
