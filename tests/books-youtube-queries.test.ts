import { afterEach, beforeEach, expect, test } from "vitest";
import { youtubeRecording } from "@/books/youtube-queries";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, episodes, links, sources, topics } from "@/db/schema";

const now = new Date("2026-02-01T12:00:00Z");
const VIDEO_ID = "e2eVideo001";
const WATCH_URL = "https://www.youtube.com/watch?v=e2eVideo001";

let db: Database;

beforeEach(async () => {
  db = await openDatabase();
  await db.insert(topics).values([{ id: "classic", name: "Классика", position: 0 }]);
  await db.insert(sources).values([
    { id: "akniga", name: "Акнига", host: "akniga.org" },
    { id: "librivox", name: "LibriVox", host: "librivox.org" },
    { id: "youtube", name: "YouTube", host: "youtube.com" },
  ]);
}, 30000);

afterEach(async () => {
  await closeDatabase(db);
});

async function seedEntry(slug: string, fields: Partial<typeof entries.$inferInsert> = {}) {
  const [entry] = await db
    .insert(entries)
    .values({
      slug,
      title: "Пикник на обочине",
      author: "Аркадий и Борис Стругацкие",
      kind: "audiobook",
      status: "published",
      topicId: "classic",
      activities: [],
      ...fields,
    })
    .returning();
  if (!entry) throw new Error(`нет записи ${slug}`);
  return entry;
}

interface BookOptions {
  entry?: Partial<typeof entries.$inferInsert>;
  link?: Partial<typeof links.$inferInsert>;
  episode?: Partial<typeof episodes.$inferInsert>;
}

async function addYoutubeBook(slug: string, options: BookOptions = {}) {
  const entry = await seedEntry(slug, options.entry);
  const key = options.episode?.key ?? VIDEO_ID;
  const url = options.link?.url ?? `https://www.youtube.com/watch?v=${key}`;
  await db.insert(links).values({
    entryId: entry.id,
    sourceId: "youtube",
    url,
    narrator: "Александр Бордуков",
    durationMinutes: 90,
    position: 0,
    access: "free",
    basis: "rightsholder",
    ...options.link,
  });
  const [episode] = await db
    .insert(episodes)
    .values({
      entryId: entry.id,
      key: VIDEO_ID,
      title: "Пикник на обочине",
      durationSeconds: 5400,
      url,
      audioUrl: null,
      status: "published",
      ...options.episode,
    })
    .returning();
  if (!episode) throw new Error(`нет выпуска ${slug}`);
  return { entry, episode, url };
}

test("запись YouTube возвращается с номером видео, адресом, чтецом и длительностью", async () => {
  const book = await seedEntry("piknik-na-obochine");
  await db.insert(links).values([
    {
      entryId: book.id,
      sourceId: "akniga",
      url: "https://akniga.org/piknik-na-obochine",
      position: 0,
      access: "free",
      basis: "platform_rules",
    },
    {
      entryId: book.id,
      sourceId: "youtube",
      url: WATCH_URL,
      narrator: "Александр Бордуков",
      durationMinutes: 90,
      position: 1,
      access: "free",
      basis: "rightsholder",
    },
  ]);
  const [episode] = await db
    .insert(episodes)
    .values({
      entryId: book.id,
      key: VIDEO_ID,
      title: "Пикник на обочине",
      durationSeconds: 5400,
      url: WATCH_URL,
      audioUrl: null,
      status: "published",
    })
    .returning();
  if (!episode) throw new Error("нет выпуска");

  expect(await youtubeRecording(db, "piknik-na-obochine")).toEqual({
    id: episode.id,
    videoId: VIDEO_ID,
    watchUrl: WATCH_URL,
    narrator: "Александр Бордуков",
    durationSeconds: 5400,
  });
});

test("без чтеца и длительности поля остаются пустыми", async () => {
  const { episode } = await addYoutubeBook("piknik-na-obochine", {
    link: { narrator: null, durationMinutes: null },
    episode: { durationSeconds: null },
  });
  expect(await youtubeRecording(db, "piknik-na-obochine")).toEqual({
    id: episode.id,
    videoId: VIDEO_ID,
    watchUrl: WATCH_URL,
    narrator: null,
    durationSeconds: null,
  });
});

test("неопубликованная запись не даёт записи YouTube", async () => {
  await addYoutubeBook("review", {
    entry: { status: "review" },
    episode: { key: "reviewVid01" },
  });
  await addYoutubeBook("rejected", {
    entry: { status: "rejected" },
    episode: { key: "rejectVid01" },
  });
  expect(await youtubeRecording(db, "review")).toBeNull();
  expect(await youtubeRecording(db, "rejected")).toBeNull();
});

test("скрытая ссылка YouTube не считается", async () => {
  await addYoutubeBook("piknik-na-obochine", {
    link: { hiddenAt: now, hiddenReason: "Жалоба" },
  });
  expect(await youtubeRecording(db, "piknik-na-obochine")).toBeNull();
});

test("неопубликованный выпуск не считается", async () => {
  await addYoutubeBook("review", { episode: { status: "review", key: "reviewVid01" } });
  await addYoutubeBook("rejected", { episode: { status: "rejected", key: "rejectVid01" } });
  expect(await youtubeRecording(db, "review")).toBeNull();
  expect(await youtubeRecording(db, "rejected")).toBeNull();
});

test("ключ выпуска не похож на номер видео — запись не подходит", async () => {
  const keys = ["short", "e2eVideo00", "e2eVideo0011", "e2eVideo00!", "librivox:1:001"];
  for (const [index, key] of keys.entries()) {
    await addYoutubeBook(`bad-key-${index}`, { episode: { key } });
  }
  for (const [index] of keys.entries()) {
    expect(await youtubeRecording(db, `bad-key-${index}`)).toBeNull();
  }
});

test("адрес выпуска должен совпадать с адресом ссылки YouTube", async () => {
  await addYoutubeBook("piknik-na-obochine", {
    episode: { url: "https://www.youtube.com/watch?v=otherVideo1" },
  });
  expect(await youtubeRecording(db, "piknik-na-obochine")).toBeNull();
});

test("видимая ссылка LibriVox важнее ссылки YouTube", async () => {
  const { entry } = await addYoutubeBook("piknik-na-obochine");
  await db.insert(links).values({
    entryId: entry.id,
    sourceId: "librivox",
    url: "https://librivox.org/piknik-na-obochine/",
    narrator: "Иван Чтец",
    position: 1,
    access: "free",
    basis: "public_domain",
  });
  expect(await youtubeRecording(db, "piknik-na-obochine")).toBeNull();
});

test("скрытая ссылка LibriVox не мешает записи YouTube", async () => {
  const { entry, episode } = await addYoutubeBook("piknik-na-obochine");
  await db.insert(links).values({
    entryId: entry.id,
    sourceId: "librivox",
    url: "https://librivox.org/piknik-na-obochine/",
    narrator: "Иван Чтец",
    position: 1,
    access: "free",
    basis: "public_domain",
    hiddenAt: now,
    hiddenReason: "Жалоба",
  });
  expect(await youtubeRecording(db, "piknik-na-obochine")).toEqual({
    id: episode.id,
    videoId: VIDEO_ID,
    watchUrl: WATCH_URL,
    narrator: "Александр Бордуков",
    durationSeconds: 5400,
  });
});

test("неизвестный адрес и адрес с нулевым байтом возвращают null", async () => {
  await addYoutubeBook("piknik-na-obochine");
  expect(await youtubeRecording(db, "unknown")).toBeNull();
  await expect(youtubeRecording(db, "piknik-na-obochine\u0000")).resolves.toBeNull();
});
