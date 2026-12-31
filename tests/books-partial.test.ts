import { afterEach, beforeEach, expect, test } from "vitest";
import { collectLibrivox, type LibrivoxListed } from "@/books/collect-librivox";
import { collectYoutube, type YoutubeListed } from "@/books/collect-youtube";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, episodes, links, sources, topics } from "@/db/schema";

const API_KEY = "AIzaSyTEST_SECRET_KEY_12345";
const now = new Date("2026-02-01T12:00:00Z");
const later = new Date("2026-03-01T10:00:00Z");

interface RawSection {
  section_number?: string | number;
  title?: string;
  listen_url?: string;
  playtime?: string | number;
  readers?: { display_name?: string }[];
}

interface RawBook {
  id?: string;
  url_librivox?: string;
  sections?: RawSection[];
}

function section(number: number, fields: Partial<RawSection> = {}): RawSection {
  return {
    section_number: String(number),
    title: `Глава ${number}`,
    listen_url: `https://archive.org/download/book/${number}.mp3`,
    playtime: "60",
    readers: [{ display_name: "Анна" }],
    ...fields,
  };
}

function librivoxResponse(id: string, fields: Partial<RawBook> = {}) {
  return {
    books: [
      {
        id,
        url_librivox: `https://librivox.org/book-${id}/`,
        sections: [section(1, { title: `Глава ${id}` })],
        ...fields,
      },
    ],
  };
}

function librivoxSource(responses: Record<string, unknown>) {
  const events: string[] = [];
  return {
    events,
    fetchJson: async (url: string) => {
      const id = new URL(url).searchParams.get("id") ?? "";
      events.push(`fetch:${id}`);
      const response = responses[id];
      if (response === undefined) throw new Error(`нет ответа для ${id}`);
      if (response instanceof Error) throw response;
      return response;
    },
    pause: async () => {
      events.push("pause");
    },
  };
}

function listedLibrivox(
  id: string,
  title = "Вешние воды",
  author = "Иван Тургенев",
): LibrivoxListed {
  return { id, title, author, topic: "classic" };
}

interface VideoOptions {
  duration?: string;
  privacyStatus?: string;
  embeddable?: boolean;
  regionRestriction?: Record<string, unknown>;
}

function youtubeVideo(id: string, options: VideoOptions = {}) {
  return {
    kind: "youtube#video",
    id,
    contentDetails: {
      duration: options.duration ?? "PT10M",
      ...(options.regionRestriction === undefined
        ? {}
        : { regionRestriction: options.regionRestriction }),
    },
    status: {
      privacyStatus: options.privacyStatus ?? "public",
      embeddable: options.embeddable ?? true,
    },
  };
}

function fakeYoutube(respond: (ids: string[]) => unknown) {
  const urls: string[] = [];
  const fetchJson = async (url: string): Promise<unknown> => {
    urls.push(url);
    const ids = (new URL(url).searchParams.get("id") ?? "").split(",").filter((id) => id !== "");
    return respond(ids);
  };
  return { urls, fetchJson };
}

function videosApi(items: Record<string, unknown>) {
  return fakeYoutube((ids) => ({
    kind: "youtube#videoListResponse",
    items: ids.filter((id) => Object.hasOwn(items, id)).map((id) => items[id]),
  }));
}

function listedYoutube(videoId: string, title: string): YoutubeListed {
  return { videoId, title, author: "Иван Тургенев", topic: "classic" };
}

function expectShortLine(line: string): void {
  expect(line.trim()).not.toBe("");
  expect(line).not.toMatch(/[\r\n]/);
  expect(line.length).toBeLessThan(300);
}

let db: Database;

beforeEach(async () => {
  db = await openDatabase();
  await db.insert(topics).values([
    { id: "classic", name: "Классика", position: 0 },
    { id: "kids", name: "Детям", position: 1 },
  ]);
}, 30000);

afterEach(async () => {
  await closeDatabase(db);
});

async function seedBook(slug: string, title: string, author = "Тургенев Иван") {
  const [book] = await db
    .insert(entries)
    .values({
      slug,
      title,
      author,
      kind: "audiobook",
      status: "published",
      topicId: "classic",
      activities: [],
    })
    .returning();
  if (!book) throw new Error(`нет записи ${slug}`);
  return book;
}

test("LibriVox: чужой id книги в ответе даёт ошибку и ничего не пишет", async () => {
  await db.insert(sources).values({ id: "librivox", name: "LibriVox", host: "librivox.org" });
  const book = await seedBook("veshnie-vody", "Вешние воды");
  const existingUrl = "https://librivox.org/book-61/";
  await db.insert(links).values({
    entryId: book.id,
    sourceId: "librivox",
    url: existingUrl,
    narrator: "Старый чтец",
    durationMinutes: 10,
    position: 0,
    access: "free",
    basis: "public_domain",
  });
  await db.insert(episodes).values({
    entryId: book.id,
    key: "librivox:61:001",
    title: "Старая глава",
    durationSeconds: 60,
    url: existingUrl,
    audioUrl: "https://archive.org/download/old/1.mp3",
    status: "published",
  });
  const entriesBefore = await db.select().from(entries);
  const linksBefore = await db.select().from(links);
  const episodesBefore = await db.select().from(episodes);

  const api = librivoxSource({
    "12": librivoxResponse("999", { sections: [section(1, { title: "Новая глава" })] }),
    "61": librivoxResponse("999", {
      url_librivox: existingUrl,
      sections: [section(1, { title: "Подменённая глава" })],
    }),
  });
  const report = await collectLibrivox(
    db,
    [
      listedLibrivox("12", "Новая книга", "Другой Автор"),
      listedLibrivox("61", "Вешние воды", "Иван Тургенев"),
    ],
    api.fetchJson,
    api.pause,
    now,
  );

  expect(report).toMatchObject({ added: 0, linked: 0, updated: 0, skipped: 0 });
  expect(report.errors).toHaveLength(2);
  for (const line of report.errors) expectShortLine(line);
  expect(report.errors.some((line) => line.includes("12"))).toBe(true);
  expect(report.errors.some((line) => line.includes("61"))).toBe(true);
  expect(await db.select().from(entries)).toEqual(entriesBefore);
  expect(await db.select().from(links)).toEqual(linksBefore);
  expect(await db.select().from(episodes)).toEqual(episodesBefore);
});

test("LibriVox: частичный ответ не удаляет главы и откатывает обновление ссылки", async () => {
  await db.insert(sources).values({ id: "librivox", name: "LibriVox", host: "librivox.org" });
  const book = await seedBook("veshnie-vody", "Вешние воды");
  const url = "https://librivox.org/book-61/";
  await db.insert(links).values({
    entryId: book.id,
    sourceId: "librivox",
    url,
    narrator: "Старый чтец",
    durationMinutes: 99,
    position: 0,
    access: "free",
    basis: "public_domain",
  });
  await db.insert(episodes).values(
    [1, 2, 3, 4].map((number) => ({
      entryId: book.id,
      key: `librivox:61:${String(number).padStart(3, "0")}`,
      title: `Старая глава ${number}`,
      durationSeconds: 60,
      url,
      audioUrl: `https://archive.org/download/old/${number}.mp3`,
      status: "published" as const,
    })),
  );
  const entriesBefore = await db.select().from(entries);
  const linksBefore = await db.select().from(links);
  const episodesBefore = await db.select().from(episodes);

  const api = librivoxSource({
    "61": librivoxResponse("61", {
      url_librivox: url,
      sections: [
        section(1, {
          title: "Новая первая",
          playtime: "300",
          readers: [{ display_name: "Борис" }],
        }),
      ],
    }),
  });
  const report = await collectLibrivox(
    db,
    [listedLibrivox("61", "Вешние воды", "Иван Тургенев")],
    api.fetchJson,
    api.pause,
    now,
  );

  expect(report).toMatchObject({ added: 0, linked: 0, updated: 0, skipped: 0 });
  expect(report.errors).toHaveLength(1);
  expect(report.errors[0]).toContain("61");
  for (const line of report.errors) expectShortLine(line);
  expect(await db.select().from(entries)).toEqual(entriesBefore);
  expect(await db.select().from(links)).toEqual(linksBefore);
  expect(await db.select().from(episodes)).toEqual(episodesBefore);
});

test("LibriVox: ответ ровно с половиной глав принимается", async () => {
  await db.insert(sources).values({ id: "librivox", name: "LibriVox", host: "librivox.org" });
  const book = await seedBook("veshnie-vody", "Вешние воды");
  const url = "https://librivox.org/book-61/";
  await db.insert(links).values({
    entryId: book.id,
    sourceId: "librivox",
    url,
    narrator: "Старый чтец",
    durationMinutes: 99,
    position: 0,
    access: "free",
    basis: "public_domain",
  });
  await db.insert(episodes).values(
    [1, 2, 3, 4].map((number) => ({
      entryId: book.id,
      key: `librivox:61:${String(number).padStart(3, "0")}`,
      title: `Старая глава ${number}`,
      durationSeconds: 60,
      url,
      audioUrl: `https://archive.org/download/old/${number}.mp3`,
      status: "published" as const,
    })),
  );

  const api = librivoxSource({
    "61": librivoxResponse("61", {
      url_librivox: url,
      sections: [section(1, { title: "Первая" }), section(2, { title: "Вторая" })],
    }),
  });
  const report = await collectLibrivox(
    db,
    [listedLibrivox("61", "Вешние воды", "Иван Тургенев")],
    api.fetchJson,
    api.pause,
    now,
  );

  expect(report).toEqual({ added: 0, linked: 0, updated: 1, skipped: 0, errors: [] });
  const chapterRows = await db.select().from(episodes).orderBy(episodes.key);
  expect(chapterRows).toHaveLength(2);
  expect(chapterRows.map((row) => row.key)).toEqual(["librivox:61:001", "librivox:61:002"]);
});

test("YouTube: повреждённые данные видео не скрывают видимую ссылку и дают ошибки", async () => {
  const ids = ["badState001", "noDetails01", "badDur00001"];
  const books = ids.map((videoId, index) => listedYoutube(videoId, `Книга ${index + 1}`));
  const validItems: Record<string, unknown> = {};
  for (const id of ids) validItems[id] = youtubeVideo(id);
  const firstApi = videosApi(validItems);
  const firstReport = await collectYoutube(db, books, firstApi.fetchJson, API_KEY, now);
  expect(firstReport).toEqual({
    added: 3,
    linked: 0,
    updated: 0,
    hidden: 0,
    skipped: 0,
    errors: [],
  });
  const entriesBefore = await db.select().from(entries).orderBy(entries.id);
  const linksBefore = await db.select().from(links).orderBy(links.id);
  const episodesBefore = await db.select().from(episodes).orderBy(episodes.id);

  const first = ids[0] ?? "";
  const second = ids[1] ?? "";
  const third = ids[2] ?? "";
  const malformedItems = [
    { kind: "youtube#video", id: first, contentDetails: { duration: "PT10M" } },
    {
      kind: "youtube#video",
      id: second,
      status: { privacyStatus: "public", embeddable: true },
    },
    {
      kind: "youtube#video",
      id: third,
      contentDetails: { duration: "два часа" },
      status: { privacyStatus: "public", embeddable: true },
    },
  ];
  const secondApi = fakeYoutube(() => ({
    kind: "youtube#videoListResponse",
    items: malformedItems,
  }));
  const secondReport = await collectYoutube(db, books, secondApi.fetchJson, API_KEY, later);

  expect(secondReport).toMatchObject({ added: 0, linked: 0, updated: 0, hidden: 0, skipped: 0 });
  expect(secondReport.errors).toHaveLength(3);
  for (const line of secondReport.errors) expectShortLine(line);
  for (const id of ids) {
    expect(secondReport.errors.some((line) => line.includes(id))).toBe(true);
  }
  expect(await db.select().from(entries).orderBy(entries.id)).toEqual(entriesBefore);
  expect(await db.select().from(links).orderBy(links.id)).toEqual(linksBefore);
  expect(await db.select().from(episodes).orderBy(episodes.id)).toEqual(episodesBefore);
});

test("YouTube: элемент ответа не объект не скрывает видимую ссылку", async () => {
  const id = "notObject01";
  const books = [listedYoutube(id, "Книга без объекта")];
  const firstApi = videosApi({ [id]: youtubeVideo(id) });
  const firstReport = await collectYoutube(db, books, firstApi.fetchJson, API_KEY, now);
  expect(firstReport).toEqual({
    added: 1,
    linked: 0,
    updated: 0,
    hidden: 0,
    skipped: 0,
    errors: [],
  });
  const linksBefore = await db.select().from(links);
  const episodesBefore = await db.select().from(episodes);

  const secondApi = fakeYoutube(() => ({ kind: "youtube#videoListResponse", items: [null] }));
  const secondReport = await collectYoutube(db, books, secondApi.fetchJson, API_KEY, later);

  expect(secondReport).toMatchObject({ added: 0, linked: 0, updated: 0, hidden: 0, skipped: 0 });
  expect(secondReport.errors).toHaveLength(1);
  expect(secondReport.errors[0]).toContain(id);
  for (const line of secondReport.errors) expectShortLine(line);
  expect(await db.select().from(links)).toEqual(linksBefore);
  expect(await db.select().from(episodes)).toEqual(episodesBefore);
});

test("YouTube: пропавшее, приватное, невстраиваемое, региональное и короткое видео скрывают ссылку", async () => {
  const goneId = "gone0000001";
  const privateId = "private0001";
  const noEmbedId = "noEmbed0001";
  const regionId = "region00001";
  const shortId = "short000001";
  const ids = [goneId, privateId, noEmbedId, regionId, shortId];
  const books = ids.map((videoId, index) => listedYoutube(videoId, `Книга ${index + 1}`));
  const validItems: Record<string, unknown> = {};
  for (const id of ids) validItems[id] = youtubeVideo(id);
  const firstApi = videosApi(validItems);
  const firstReport = await collectYoutube(db, books, firstApi.fetchJson, API_KEY, now);
  expect(firstReport).toMatchObject({ added: 5, errors: [] });

  const secondApi = videosApi({
    [privateId]: youtubeVideo(privateId, { privacyStatus: "private" }),
    [noEmbedId]: youtubeVideo(noEmbedId, { embeddable: false }),
    [regionId]: youtubeVideo(regionId, { regionRestriction: { blocked: ["RU"] } }),
    [shortId]: youtubeVideo(shortId, { duration: "PT2M59S" }),
  });
  const secondReport = await collectYoutube(db, books, secondApi.fetchJson, API_KEY, later);

  expect(secondReport).toEqual({
    added: 0,
    linked: 0,
    updated: 0,
    hidden: 5,
    skipped: 0,
    errors: [],
  });
  const hiddenRows = await db.select().from(links).orderBy(links.id);
  expect(hiddenRows).toHaveLength(5);
  for (const row of hiddenRows) {
    expect(row.hiddenAt?.toISOString()).toBe(later.toISOString());
    expect(row.hiddenReason?.trim().length ?? 0).toBeGreaterThan(0);
  }
  expect(await db.select().from(episodes)).toHaveLength(5);
});

test("YouTube: пустой ответ на партию из двух видео — ошибка партии, ссылки остаются", async () => {
  const ids = ["batchEmpty1", "batchEmpty2"];
  const books = ids.map((videoId, index) => listedYoutube(videoId, `Книга ${index + 1}`));
  const validItems: Record<string, unknown> = {};
  for (const id of ids) validItems[id] = youtubeVideo(id);
  const firstApi = videosApi(validItems);
  const firstReport = await collectYoutube(db, books, firstApi.fetchJson, API_KEY, now);
  expect(firstReport).toMatchObject({ added: 2, errors: [] });
  const entriesBefore = await db.select().from(entries).orderBy(entries.id);
  const linksBefore = await db.select().from(links).orderBy(links.id);
  const episodesBefore = await db.select().from(episodes).orderBy(episodes.id);

  const secondApi = fakeYoutube(() => ({ kind: "youtube#videoListResponse", items: [] }));
  const secondReport = await collectYoutube(db, books, secondApi.fetchJson, API_KEY, later);

  expect(secondReport).toMatchObject({ added: 0, linked: 0, updated: 0, hidden: 0, skipped: 0 });
  expect(secondReport.errors).toHaveLength(1);
  for (const line of secondReport.errors) expectShortLine(line);
  expect(await db.select().from(entries).orderBy(entries.id)).toEqual(entriesBefore);
  expect(await db.select().from(links).orderBy(links.id)).toEqual(linksBefore);
  expect(await db.select().from(episodes).orderBy(episodes.id)).toEqual(episodesBefore);
});

test("YouTube: пустой ответ на одно видео по-прежнему скрывает его ссылку", async () => {
  const id = "singleGone1";
  const books = [listedYoutube(id, "Одна книга")];
  const firstApi = videosApi({ [id]: youtubeVideo(id) });
  const firstReport = await collectYoutube(db, books, firstApi.fetchJson, API_KEY, now);
  expect(firstReport).toMatchObject({ added: 1, errors: [] });

  const secondApi = fakeYoutube(() => ({ kind: "youtube#videoListResponse", items: [] }));
  const secondReport = await collectYoutube(db, books, secondApi.fetchJson, API_KEY, later);

  expect(secondReport).toEqual({
    added: 0,
    linked: 0,
    updated: 0,
    hidden: 1,
    skipped: 0,
    errors: [],
  });
  const [link] = await db.select().from(links);
  expect(link?.hiddenAt?.toISOString()).toBe(later.toISOString());
});
