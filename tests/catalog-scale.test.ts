import { expect, test, vi } from "vitest";
import { homeEntries, publishedEntries } from "@/catalog/home-entries";
import { similarEntries } from "@/catalog/queries";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import type { Activity } from "@/home/types";

const shared = vi.hoisted(() => ({
  db: null as unknown,
  failing: false,
}));

vi.mock("@/db/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db/client")>();
  return {
    ...actual,
    sharedDatabase: async () => {
      if (shared.failing || shared.db === null) {
        throw new Error("PGLITE_INTERNAL_DATABASE_ERROR");
      }
      return shared.db;
    },
  };
});

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});

const hidden = {
  hiddenAt: new Date("2025-01-01T00:00:00Z"),
  hiddenReason: "Снято",
};

async function withDatabase(run: (db: Database) => Promise<void>): Promise<void> {
  const db = await openDatabase();
  try {
    await run(db);
  } finally {
    await closeDatabase(db);
  }
}

test("entriesBySlugs возвращает опубликованные записи с видимой ссылкой в порядке входа", async () => {
  await withDatabase(async (db) => {
    await db.insert(topics).values([
      { id: "stories", name: "Сказки", position: 1 },
      { id: "books", name: "Книги", position: 2 },
    ]);
    await db.insert(sources).values({ id: "radio", name: "Радио", host: "radio.example" });

    const record = {
      status: "published" as const,
      kind: "audiobook" as const,
      title: "Запись",
      author: "Автор",
      topicId: "stories",
      activities: ["cook"] as Activity[],
      sitting: "hour" as const,
    };
    const rows = await db
      .insert(entries)
      .values([
        { ...record, slug: "first" },
        { ...record, slug: "second" },
        { ...record, slug: "third", topicId: "books" },
        { ...record, slug: "review", status: "review" },
        { ...record, slug: "rejected", status: "rejected" },
        { ...record, slug: "hidden-only" },
        { ...record, slug: "no-links" },
        { ...record, slug: "mixed-links" },
      ])
      .returning({ id: entries.id, slug: entries.slug });
    const idOf = new Map(rows.map((row) => [row.slug, row.id]));

    await db.insert(links).values([
      ...rows
        .filter((row) => row.slug !== "no-links" && row.slug !== "mixed-links")
        .map((row) => ({
          entryId: row.id,
          sourceId: "radio",
          url: `https://radio.example/${row.slug}`,
          position: 1,
          access: "free" as const,
          basis: "author" as const,
          ...(row.slug === "hidden-only" ? hidden : {}),
        })),
      {
        entryId: idOf.get("mixed-links") ?? 0,
        sourceId: "radio",
        url: "https://radio.example/mixed-hidden",
        position: 0,
        access: "free" as const,
        ...hidden,
      },
      {
        entryId: idOf.get("mixed-links") ?? 0,
        sourceId: "radio",
        url: "https://radio.example/mixed-visible",
        position: 1,
        access: "free" as const,
        basis: "author" as const,
      },
    ]);

    const { entriesBySlugs } = await import("@/catalog/home-entries");
    const all = await publishedEntries(db);
    const expected = ["second", "first", "mixed-links", "third"].map((slug) => {
      const entry = all.find((item) => item.slug === slug);
      if (entry === undefined) throw new Error(`В каталоге нет записи ${slug}`);
      return entry;
    });

    const input = [
      "second",
      "first",
      "first",
      "mixed-links",
      "unknown",
      "review",
      "rejected",
      "hidden-only",
      "no-links",
      "third",
      "",
      "Bad Slug",
      "bad\0slug",
      "a/b",
      "x".repeat(201),
    ];
    expect(await entriesBySlugs(db, input)).toEqual(expected);
    expect(await entriesBySlugs(db, [])).toEqual([]);
  });
});

test("similarTo совпадает с similarEntries на 150 записях и не включает саму запись", async () => {
  await withDatabase(async (db) => {
    const topicRows = Array.from({ length: 4 }, (_, index) => ({
      id: `topic-${index}`,
      name: `Тема ${index}`,
      position: index,
    }));
    await db.insert(topics).values(topicRows);
    await db.insert(sources).values({ id: "radio", name: "Радио", host: "radio.example" });

    const kinds = ["podcast", "youtube", "audiobook", "audio_drama"] as const;
    const activitySets: Activity[][] = [
      [],
      ["train"],
      ["cook", "work"],
      ["sleep"],
      ["clean", "cook"],
      ["train", "work"],
    ];
    const rows = Array.from({ length: 150 }, (_, index) => {
      const withCover = index % 3 !== 0;
      const month = (index % 12) + 1;
      const day = (index % 28) + 1;
      return {
        slug: `record-${index}`,
        status: "published" as const,
        kind: kinds[index % kinds.length] ?? "podcast",
        title: `Запись ${index}`,
        author: `Автор ${index % 12}`,
        note: index % 4 === 0 ? `Заметка ${index}` : null,
        topicId: `topic-${index % topicRows.length}`,
        activities: activitySets[index % activitySets.length] ?? [],
        sitting: (["short", "hour", "parts", null] as const)[index % 4] ?? null,
        ownerPick: index % 7 === 0,
        cover: withCover ? `cover-${index % 5}` : null,
        coverWidth: withCover ? 400 : null,
        coverHeight: withCover ? 600 : null,
        color: withCover ? "#123456" : null,
        addedOn:
          index % 5 === 0
            ? null
            : `${2023 + (index % 3)}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      };
    });
    const inserted = await db
      .insert(entries)
      .values(rows)
      .returning({ id: entries.id, slug: entries.slug });
    await db.insert(links).values(
      inserted.map((row, index) => ({
        entryId: row.id,
        sourceId: "radio",
        url: `https://radio.example/${row.slug}`,
        position: 1,
        access: index % 2 === 0 ? ("free" as const) : ("paid" as const),
        basis: index % 2 === 0 ? ("author" as const) : ("official_platform" as const),
        durationMinutes: index % 3 === 0 ? 60 + index : null,
      })),
    );

    const { similarTo } = await import("@/catalog/queries");
    const all = await publishedEntries(db);
    expect(all).toHaveLength(150);
    for (const index of [0, 1, 4, 23, 77, 149]) {
      const entry = all[index];
      if (entry === undefined) throw new Error(`Нет записи с индексом ${index}`);
      const base = {
        slug: entry.slug,
        topic: entry.topic,
        kind: entry.kind,
        activities: entry.activities,
      };
      const actual = await similarTo(db, base);
      expect(actual).toEqual(similarEntries(base, all));
      expect(actual.some((item) => item.slug === base.slug)).toBe(false);
    }
  });

  await withDatabase(async (db) => {
    await db.insert(topics).values([
      { id: "stories", name: "Сказки", position: 1 },
      { id: "books", name: "Книги", position: 2 },
    ]);
    await db.insert(sources).values({ id: "radio", name: "Радио", host: "radio.example" });
    const record = {
      status: "published" as const,
      kind: "podcast" as const,
      author: "Автор",
      topicId: "stories",
      activities: ["cook"] as Activity[],
      sitting: "hour" as const,
    };
    const rows = await db
      .insert(entries)
      .values([
        { ...record, slug: "base", title: "Основа" },
        { ...record, slug: "one", title: "Первая", kind: "audiobook" },
        {
          ...record,
          slug: "two",
          title: "Вторая",
          topicId: "books",
          activities: [],
          cover: "two",
          coverWidth: 400,
          coverHeight: 600,
          color: "#123456",
          addedOn: "2026-01-01",
        },
      ])
      .returning({ id: entries.id, slug: entries.slug });
    await db.insert(links).values(
      rows.map((row) => ({
        entryId: row.id,
        sourceId: "radio",
        url: `https://radio.example/${row.slug}`,
        position: 1,
        access: "free" as const,
        basis: "author" as const,
      })),
    );

    const { similarTo } = await import("@/catalog/queries");
    const all = await publishedEntries(db);
    const baseEntry = all.find((entry) => entry.slug === "base");
    if (baseEntry === undefined) throw new Error("Нет исходной записи");
    const base = {
      slug: baseEntry.slug,
      topic: baseEntry.topic,
      kind: baseEntry.kind,
      activities: baseEntry.activities,
    };
    const actual = await similarTo(db, base);
    expect(actual).toEqual(similarEntries(base, all));
    expect(actual.some((entry) => entry.slug === base.slug)).toBe(false);
    expect(actual).toHaveLength(2);
  });
});

test("homeEntries отдаёт только записи с занятиями в порядке id", async () => {
  await withDatabase(async (db) => {
    await db.insert(topics).values({ id: "stories", name: "Сказки", position: 1 });
    await db.insert(sources).values({ id: "radio", name: "Радио", host: "radio.example" });
    const record = {
      status: "published" as const,
      kind: "audiobook" as const,
      author: "Автор",
      topicId: "stories",
      sitting: "hour" as const,
    };
    const rows = await db
      .insert(entries)
      .values([
        {
          ...record,
          slug: "first",
          title: "Первая",
          activities: ["train"] as Activity[],
          cover: "first",
          coverWidth: 400,
          coverHeight: 600,
          color: "#111111",
          addedOn: "2026-01-01",
        },
        { ...record, slug: "empty-a", title: "Без занятий", activities: [] as Activity[] },
        { ...record, slug: "second", title: "Вторая", activities: ["cook", "work"] as Activity[] },
        { ...record, slug: "empty-b", title: "Тоже без занятий", activities: [] as Activity[] },
        {
          ...record,
          slug: "third",
          title: "Третья",
          activities: ["sleep"] as Activity[],
          addedOn: "2024-01-01",
        },
      ])
      .returning({ id: entries.id, slug: entries.slug });
    await db.insert(links).values(
      rows.map((row) => ({
        entryId: row.id,
        sourceId: "radio",
        url: `https://radio.example/${row.slug}`,
        position: 1,
        access: "free" as const,
        basis: "author" as const,
      })),
    );

    const result = await homeEntries(db);
    expect(result.map((entry) => entry.slug)).toEqual(["first", "second", "third"]);
    expect(result.every((entry) => entry.activities.length > 0)).toBe(true);
  });
});

test("POST /api/entries проверяет тело, отдаёт записи и запрещает кэш", async () => {
  const { POST } = await import("@/app/api/entries/route");
  const post = (body: string) =>
    POST(
      new Request("http://localhost/api/entries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }),
    );

  shared.failing = true;
  shared.db = null;
  try {
    const invalidBodies = [
      "не json",
      JSON.stringify({}),
      JSON.stringify({ slugs: "first" }),
      JSON.stringify({ slugs: { 0: "first" } }),
      JSON.stringify({ slugs: ["first", 42] }),
      JSON.stringify({ slugs: ["first", null] }),
      JSON.stringify({ slugs: Array.from({ length: 501 }, (_, i) => `slug-${i}`) }),
    ];
    for (const body of invalidBodies) {
      const response = await post(body);
      expect(response.status).toBe(400);
      const text = await response.text();
      expect(text).not.toContain("PGLITE_INTERNAL_DATABASE_ERROR");
    }
  } finally {
    shared.failing = false;
    shared.db = null;
  }

  await withDatabase(async (db) => {
    await db.insert(topics).values({ id: "stories", name: "Сказки", position: 1 });
    await db.insert(sources).values({ id: "radio", name: "Радио", host: "radio.example" });
    const record = {
      status: "published" as const,
      kind: "audiobook" as const,
      author: "Автор",
      topicId: "stories",
      activities: ["cook"] as Activity[],
      sitting: "hour" as const,
    };
    const rows = await db
      .insert(entries)
      .values([
        { ...record, slug: "alpha", title: "Альфа" },
        { ...record, slug: "beta", title: "Бета" },
      ])
      .returning({ id: entries.id, slug: entries.slug });
    await db.insert(links).values(
      rows.map((row) => ({
        entryId: row.id,
        sourceId: "radio",
        url: `https://radio.example/${row.slug}`,
        position: 1,
        access: "free" as const,
        basis: "author" as const,
      })),
    );

    shared.db = db;
    try {
      const all = await publishedEntries(db);
      const expected = ["beta", "alpha"].map((slug) => {
        const entry = all.find((item) => item.slug === slug);
        if (entry === undefined) throw new Error(`Нет записи ${slug}`);
        return entry;
      });
      const response = await post(JSON.stringify({ slugs: ["beta", "missing", "alpha"] }));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(await response.json()).toEqual({ entries: expected });
    } finally {
      shared.db = null;
    }
  });
});
