import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, episodes, topics } from "@/db/schema";
import { latestEpisodes } from "@/podcasts/queries";
import { decideEpisode, reviewQueue } from "@/podcasts/queue";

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

function first<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) throw new Error("пустой returning");
  return row;
}

async function addEpisode(db: Database, values: typeof episodes.$inferInsert): Promise<number> {
  return first(await db.insert(episodes).values(values).returning({ id: episodes.id })).id;
}

test("очередь владельца показывает только проверку: новые сначала, без даты в конце, с шоу и причиной", async () => {
  await withEntries(
    [
      { slug: "first-show", title: "Шоу А" },
      { slug: "second-show", title: "Шоу Б" },
    ],
    async (db, ids) => {
      const older = await addEpisode(db, {
        entryId: entryId(ids, "first-show"),
        key: "older",
        title: "Старый на проверке",
        publishedAt: new Date("2026-01-10T10:00:00Z"),
        durationSeconds: 600,
        url: "https://example.org/older",
        status: "review",
        reason: "trailer",
      });
      const newer = await addEpisode(db, {
        entryId: entryId(ids, "second-show"),
        key: "newer",
        title: "Новый на проверке",
        publishedAt: new Date("2026-02-10T10:00:00Z"),
        durationSeconds: 900,
        url: "https://example.org/newer",
        status: "review",
        reason: "short",
      });
      const undated = await addEpisode(db, {
        entryId: entryId(ids, "first-show"),
        key: "undated",
        title: "Без даты",
        publishedAt: null,
        durationSeconds: null,
        url: "https://example.org/undated",
        status: "review",
        reason: "no_date",
      });
      await addEpisode(db, {
        entryId: entryId(ids, "first-show"),
        key: "published",
        title: "Опубликован",
        publishedAt: new Date("2026-03-10T10:00:00Z"),
        durationSeconds: 600,
        url: "https://example.org/published",
        status: "published",
        reason: null,
      });
      await addEpisode(db, {
        entryId: entryId(ids, "second-show"),
        key: "rejected",
        title: "Отклонён",
        publishedAt: new Date("2026-04-10T10:00:00Z"),
        durationSeconds: 600,
        url: "https://example.org/rejected",
        status: "rejected",
        reason: "trailer",
      });

      expect(await reviewQueue(db)).toEqual([
        {
          id: newer,
          show: "Шоу Б",
          title: "Новый на проверке",
          publishedAt: new Date("2026-02-10T10:00:00Z"),
          durationSeconds: 900,
          url: "https://example.org/newer",
          reason: "short",
        },
        {
          id: older,
          show: "Шоу А",
          title: "Старый на проверке",
          publishedAt: new Date("2026-01-10T10:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/older",
          reason: "trailer",
        },
        {
          id: undated,
          show: "Шоу А",
          title: "Без даты",
          publishedAt: null,
          durationSeconds: null,
          url: "https://example.org/undated",
          reason: "no_date",
        },
      ]);
    },
  );
});

test("решение владельца публикует и отклоняет выпуск, включая уже опубликованный", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const entry = entryId(ids, "show");
    const toPublish = await addEpisode(db, {
      entryId: entry,
      key: "to-publish",
      title: "На публикацию",
      publishedAt: new Date("2026-01-01T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/to-publish",
      status: "review",
      reason: "trailer",
    });
    const toReject = await addEpisode(db, {
      entryId: entry,
      key: "to-reject",
      title: "На отклонение",
      publishedAt: new Date("2026-01-02T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/to-reject",
      status: "review",
      reason: "short",
    });
    const published = await addEpisode(db, {
      entryId: entry,
      key: "published",
      title: "Уже опубликован",
      publishedAt: new Date("2026-01-03T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/published",
      status: "published",
      reason: null,
    });
    const rejected = await addEpisode(db, {
      entryId: entry,
      key: "rejected",
      title: "Уже отклонён",
      publishedAt: new Date("2026-01-04T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/rejected",
      status: "rejected",
      reason: "trailer",
    });

    expect(await decideEpisode(db, toPublish, "published")).toBe(true);
    expect(await decideEpisode(db, toReject, "rejected")).toBe(true);
    expect(await decideEpisode(db, published, "rejected")).toBe(true);
    expect(await decideEpisode(db, rejected, "published")).toBe(true);

    const rows = await db.select({ id: episodes.id, status: episodes.status }).from(episodes);
    expect(rows).toHaveLength(4);
    expect(rows).toEqual(
      expect.arrayContaining([
        { id: toPublish, status: "published" },
        { id: toReject, status: "rejected" },
        { id: published, status: "rejected" },
        { id: rejected, status: "published" },
      ]),
    );
  });
});

test("неизвестный номер выпуска возвращает false и ничего не меняет", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    const known = await addEpisode(db, {
      entryId: entryId(ids, "show"),
      key: "known",
      title: "Известный выпуск",
      publishedAt: new Date("2026-01-01T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/known",
      status: "review",
      reason: "short",
    });
    const unknown = known + 1000;

    expect(await decideEpisode(db, unknown, "published")).toBe(false);
    expect(await decideEpisode(db, unknown, "rejected")).toBe(false);

    const rows = await db
      .select({ id: episodes.id, status: episodes.status })
      .from(episodes)
      .where(eq(episodes.id, known));
    expect(rows).toEqual([{ id: known, status: "review" }]);
  });
});

test("свежие выпуски: только опубликованные этого шоу, новые сначала, без даты в конце", async () => {
  await withEntries(
    [
      { slug: "show", title: "Шоу" },
      { slug: "other", title: "Другое шоу" },
    ],
    async (db, ids) => {
      const show = entryId(ids, "show");
      const rows: (typeof episodes.$inferInsert)[] = [
        {
          entryId: show,
          key: "ep-7",
          title: "Выпуск 7",
          publishedAt: new Date("2026-01-07T12:00:00Z"),
          durationSeconds: 700,
          url: "https://example.org/show/7",
          status: "published",
        },
        {
          entryId: show,
          key: "ep-6",
          title: "Выпуск 6",
          publishedAt: new Date("2026-01-06T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/show/6",
          status: "published",
        },
        {
          entryId: show,
          key: "ep-5",
          title: "Выпуск 5",
          publishedAt: new Date("2026-01-05T12:00:00Z"),
          durationSeconds: 500,
          url: "https://example.org/show/5",
          status: "published",
        },
        {
          entryId: show,
          key: "ep-4",
          title: "Выпуск 4",
          publishedAt: new Date("2026-01-04T12:00:00Z"),
          durationSeconds: 400,
          url: "https://example.org/show/4",
          status: "published",
        },
        {
          entryId: show,
          key: "ep-3",
          title: "Выпуск 3",
          publishedAt: new Date("2026-01-03T12:00:00Z"),
          durationSeconds: 300,
          url: "https://example.org/show/3",
          status: "published",
        },
        {
          entryId: show,
          key: "ep-2",
          title: "Выпуск 2",
          publishedAt: new Date("2026-01-02T12:00:00Z"),
          durationSeconds: 200,
          url: "https://example.org/show/2",
          status: "published",
        },
        {
          entryId: show,
          key: "undated",
          title: "Без даты",
          publishedAt: null,
          durationSeconds: null,
          url: "https://example.org/show/undated",
          status: "published",
        },
        {
          entryId: show,
          key: "review",
          title: "На проверке",
          publishedAt: new Date("2026-01-20T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/show/review",
          status: "review",
          reason: "no_date",
        },
        {
          entryId: show,
          key: "rejected",
          title: "Отклонённый",
          publishedAt: new Date("2026-01-21T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/show/rejected",
          status: "rejected",
          reason: "trailer",
        },
        {
          entryId: entryId(ids, "other"),
          key: "other",
          title: "Чужой выпуск",
          publishedAt: new Date("2026-01-22T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/other/1",
          status: "published",
        },
      ];
      const inserted = await db
        .insert(episodes)
        .values(rows)
        .returning({ id: episodes.id, key: episodes.key });
      const byKey = new Map(inserted.map((row) => [row.key, row.id]));

      const latest = await latestEpisodes(db, "show");
      expect(latest.map((item) => item.title)).toEqual([
        "Выпуск 7",
        "Выпуск 6",
        "Выпуск 5",
        "Выпуск 4",
        "Выпуск 3",
      ]);

      expect(await latestEpisodes(db, "show", 2)).toEqual([
        {
          id: entryId(byKey, "ep-7"),
          title: "Выпуск 7",
          publishedAt: new Date("2026-01-07T12:00:00Z"),
          durationSeconds: 700,
          url: "https://example.org/show/7",
        },
        {
          id: entryId(byKey, "ep-6"),
          title: "Выпуск 6",
          publishedAt: new Date("2026-01-06T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/show/6",
        },
      ]);

      expect(await latestEpisodes(db, "show", 10)).toEqual([
        {
          id: entryId(byKey, "ep-7"),
          title: "Выпуск 7",
          publishedAt: new Date("2026-01-07T12:00:00Z"),
          durationSeconds: 700,
          url: "https://example.org/show/7",
        },
        {
          id: entryId(byKey, "ep-6"),
          title: "Выпуск 6",
          publishedAt: new Date("2026-01-06T12:00:00Z"),
          durationSeconds: 600,
          url: "https://example.org/show/6",
        },
        {
          id: entryId(byKey, "ep-5"),
          title: "Выпуск 5",
          publishedAt: new Date("2026-01-05T12:00:00Z"),
          durationSeconds: 500,
          url: "https://example.org/show/5",
        },
        {
          id: entryId(byKey, "ep-4"),
          title: "Выпуск 4",
          publishedAt: new Date("2026-01-04T12:00:00Z"),
          durationSeconds: 400,
          url: "https://example.org/show/4",
        },
        {
          id: entryId(byKey, "ep-3"),
          title: "Выпуск 3",
          publishedAt: new Date("2026-01-03T12:00:00Z"),
          durationSeconds: 300,
          url: "https://example.org/show/3",
        },
        {
          id: entryId(byKey, "ep-2"),
          title: "Выпуск 2",
          publishedAt: new Date("2026-01-02T12:00:00Z"),
          durationSeconds: 200,
          url: "https://example.org/show/2",
        },
        {
          id: entryId(byKey, "undated"),
          title: "Без даты",
          publishedAt: null,
          durationSeconds: null,
          url: "https://example.org/show/undated",
        },
      ]);
    },
  );
});

test("неизвестный адрес шоу даёт пустой список", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    await addEpisode(db, {
      entryId: entryId(ids, "show"),
      key: "ep-1",
      title: "Выпуск 1",
      publishedAt: new Date("2026-01-01T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/show/1",
      status: "published",
    });

    expect(await latestEpisodes(db, "unknown")).toEqual([]);
  });
});

test("адрес с нулевым байтом даёт пустой список и не роняет запрос", async () => {
  await withEntries([{ slug: "show", title: "Шоу" }], async (db, ids) => {
    await addEpisode(db, {
      entryId: entryId(ids, "show"),
      key: "ep-1",
      title: "Выпуск 1",
      publishedAt: new Date("2026-01-01T12:00:00Z"),
      durationSeconds: 600,
      url: "https://example.org/show/1",
      status: "published",
    });

    await expect(latestEpisodes(db, "show\u0000")).resolves.toEqual([]);
  });
});
