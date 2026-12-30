import { expect, test } from "vitest";
import { homeEntries } from "@/catalog/home-entries";
import { closeDatabase, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";

type Opened = Awaited<ReturnType<typeof openDatabase>>;

function first<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) throw new Error("пустой returning");
  return row;
}

async function withHome(run: (db: Opened) => Promise<void>): Promise<void> {
  const db = await openDatabase();
  try {
    await run(db);
  } finally {
    await closeDatabase(db);
  }
}

async function seed(db: Opened) {
  await db.insert(topics).values([
    { id: "fiction", name: "Художественная литература", position: 1 },
    { id: "science", name: "Наука", position: 2 },
  ]);
  await db.insert(sources).values([
    { id: "audible", name: "Audible", host: "audible.com" },
    { id: "zvuk", name: "Звук", host: "zvuk.com" },
    { id: "youtube", name: "YouTube", host: "youtube.com" },
  ]);

  const metro = first(
    await db
      .insert(entries)
      .values({
        slug: "metro-2033",
        status: "published",
        kind: "audiobook",
        title: "Метро 2033",
        author: "Дмитрий Глуховский",
        note: "Постапокалипсис в московском метро",
        topicId: "fiction",
        activities: ["train", "work"],
        sitting: "hour",
        ownerPick: true,
        cover: "metro-2033",
        coverWidth: 600,
        coverHeight: 600,
        color: "#086775",
        addedOn: "2026-01-10",
      })
      .returning(),
  );
  await db.insert(links).values([
    {
      entryId: metro.id,
      sourceId: "audible",
      url: "https://www.audible.com/pd/metro-2033",
      durationMinutes: 720,
      position: 1,
      access: "paid",
      isSearch: false,
      basis: "official_platform",
    },
    {
      entryId: metro.id,
      sourceId: "youtube",
      url: "https://www.youtube.com/watch?v=metro-2033",
      position: 2,
      access: "free",
      hiddenAt: new Date("2026-01-01T00:00:00Z"),
      hiddenReason: "Удалено автором",
    },
  ]);

  const dune = first(
    await db
      .insert(entries)
      .values({
        slug: "dune",
        status: "published",
        kind: "audiobook",
        title: "Дюна",
        author: "Фрэнк Герберт",
        topicId: "science",
        activities: ["cook", "clean"],
        sitting: "short",
      })
      .returning(),
  );
  await db.insert(links).values([
    {
      entryId: dune.id,
      sourceId: "youtube",
      url: "https://www.youtube.com/watch?v=dune-hidden",
      position: 0,
      access: "free",
      hiddenAt: new Date("2026-01-02T00:00:00Z"),
      hiddenReason: "Жалоба правообладателя",
    },
    {
      entryId: dune.id,
      sourceId: "youtube",
      url: "https://www.youtube.com/watch?v=dune-late",
      durationMinutes: 60,
      position: 2,
      access: "free",
      basis: "author",
    },
    {
      entryId: dune.id,
      sourceId: "zvuk",
      url: "https://zvuk.com/album/dune",
      position: 1,
      access: "free",
      isSearch: true,
      basis: "platform_rules",
    },
  ]);

  const review = first(
    await db
      .insert(entries)
      .values({
        slug: "review-one",
        status: "review",
        kind: "podcast",
        title: "На проверке",
        author: "Автор",
        topicId: "fiction",
        activities: ["sleep"],
        sitting: "short",
      })
      .returning(),
  );
  await db.insert(links).values({
    entryId: review.id,
    sourceId: "zvuk",
    url: "https://zvuk.com/podcast/review-one",
    durationMinutes: 30,
    position: 1,
    access: "free",
    basis: "author",
  });

  const onlyHidden = first(
    await db
      .insert(entries)
      .values({
        slug: "only-hidden",
        status: "published",
        kind: "podcast",
        title: "Только скрытая ссылка",
        author: "Автор",
        topicId: "fiction",
        activities: ["clean"],
        sitting: "hour",
      })
      .returning(),
  );
  await db.insert(links).values({
    entryId: onlyHidden.id,
    sourceId: "youtube",
    url: "https://www.youtube.com/watch?v=only-hidden",
    position: 1,
    access: "free",
    hiddenAt: new Date("2026-01-03T00:00:00Z"),
    hiddenReason: "Снято",
  });

  await db.insert(entries).values({
    slug: "no-links",
    status: "published",
    kind: "podcast",
    title: "Без ссылок",
    author: "Автор",
    topicId: "science",
    activities: ["work"],
    sitting: null,
  });

  const tie = first(
    await db
      .insert(entries)
      .values({
        slug: "tie",
        status: "published",
        kind: "audio_drama",
        title: "Радиоспектакль",
        author: "Автор",
        topicId: "fiction",
        activities: ["sleep"],
        sitting: "parts",
        addedOn: "2025-12-31",
      })
      .returning(),
  );
  await db.insert(links).values([
    {
      entryId: tie.id,
      sourceId: "audible",
      url: "https://www.audible.com/pd/tie",
      durationMinutes: 300,
      position: 1,
      access: "paid",
      basis: "official_platform",
    },
    {
      entryId: tie.id,
      sourceId: "zvuk",
      url: "https://zvuk.com/album/tie",
      position: 1,
      access: "free",
      basis: "author",
    },
  ]);

  return { metro, dune, tie };
}

test("homeEntries отдаёт опубликованные записи с видимой ссылкой в порядке id", async () => {
  await withHome(async (db) => {
    const { metro, dune, tie } = await seed(db);

    expect(await homeEntries(db)).toEqual([
      {
        id: metro.id,
        slug: "metro-2033",
        title: "Метро 2033",
        author: "Дмитрий Глуховский",
        note: "Постапокалипсис в московском метро",
        kind: "audiobook",
        topic: "Художественная литература",
        activities: ["train", "work"],
        sitting: "hour",
        addedOn: "2026-01-10",
        cover: { src: "/covers/metro-2033.webp", width: 600, height: 600 },
        color: "#086775",
        link: {
          url: "https://www.audible.com/pd/metro-2033",
          source: "Audible",
          paid: true,
          isSearch: false,
          durationMinutes: 720,
        },
      },
      {
        id: dune.id,
        slug: "dune",
        title: "Дюна",
        author: "Фрэнк Герберт",
        note: null,
        kind: "audiobook",
        topic: "Наука",
        activities: ["cook", "clean"],
        sitting: "short",
        addedOn: null,
        cover: null,
        color: null,
        link: {
          url: "https://zvuk.com/album/dune",
          source: "Звук",
          paid: false,
          isSearch: true,
          durationMinutes: null,
        },
      },
      {
        id: tie.id,
        slug: "tie",
        title: "Радиоспектакль",
        author: "Автор",
        note: null,
        kind: "audio_drama",
        topic: "Художественная литература",
        activities: ["sleep"],
        sitting: "parts",
        addedOn: "2025-12-31",
        cover: null,
        color: null,
        link: {
          url: "https://www.audible.com/pd/tie",
          source: "Audible",
          paid: true,
          isSearch: false,
          durationMinutes: 300,
        },
      },
    ]);
  });
});

test("homeEntries читает записи одним запросом или двумя, а не по запросу на запись", async () => {
  await withHome(async (db) => {
    await seed(db);
    const client = (
      db as unknown as {
        $client: { query: (...args: unknown[]) => Promise<unknown> };
      }
    ).$client;
    const original = client.query;
    let count = 0;
    client.query = (...args: unknown[]) => {
      count += 1;
      return original.apply(client, args);
    };
    try {
      const result = await homeEntries(db);
      expect(result).toHaveLength(3);
      expect(count).toBeLessThanOrEqual(2);
    } finally {
      client.query = original;
    }
  });
});

test("закрытая база передаёт ошибку из homeEntries наружу", async () => {
  const db = await openDatabase();
  await closeDatabase(db);
  await expect(homeEntries(db)).rejects.toThrow();
});
