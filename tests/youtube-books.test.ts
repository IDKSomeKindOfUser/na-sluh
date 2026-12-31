import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test } from "vitest";
import { collectYoutube, type YoutubeListed } from "@/books/collect-youtube";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, episodes, links, sources, topics } from "@/db/schema";

const API_KEY = "AIzaSyTEST_SECRET_KEY_12345";
const API_BASE = "https://www.googleapis.com/youtube/v3/videos";
const now = new Date("2026-02-01T12:00:00Z");

interface RegionRestriction {
  allowed?: string[];
  blocked?: string[];
}

interface RawVideo {
  kind: "youtube#video";
  id: string;
  contentDetails: {
    duration?: string;
    regionRestriction?: RegionRestriction;
  };
  status: {
    privacyStatus?: string;
    embeddable?: boolean;
  };
}

interface RawResponse {
  kind: "youtube#videoListResponse";
  items: RawVideo[];
}

interface VideoOptions {
  duration?: string | null;
  privacyStatus?: string | null;
  embeddable?: boolean | null;
  regionRestriction?: RegionRestriction;
}

function savedResponse(): unknown {
  return JSON.parse(readFileSync("tests/fixtures/youtube-videos-books.json", "utf8"));
}

function apiVideo(id: string, options: VideoOptions = {}): RawVideo {
  const contentDetails: RawVideo["contentDetails"] = {};
  const status: RawVideo["status"] = {};
  const duration = options.duration === undefined ? "PT10M" : options.duration;
  const privacyStatus = options.privacyStatus === undefined ? "public" : options.privacyStatus;
  const embeddable = options.embeddable === undefined ? true : options.embeddable;
  if (duration !== null) contentDetails.duration = duration;
  if (options.regionRestriction !== undefined) {
    contentDetails.regionRestriction = options.regionRestriction;
  }
  if (privacyStatus !== null) status.privacyStatus = privacyStatus;
  if (embeddable !== null) status.embeddable = embeddable;
  return { kind: "youtube#video", id, contentDetails, status };
}

function apiResponse(...items: RawVideo[]): RawResponse {
  return { kind: "youtube#videoListResponse", items };
}

function fakeApi(respond: (ids: string[], url: string, call: number) => unknown) {
  const urls: string[] = [];
  let calls = 0;
  const fetchJson = async (url: string): Promise<unknown> => {
    const call = calls;
    calls++;
    urls.push(url);
    const parsed = new URL(url);
    const ids = (parsed.searchParams.get("id") ?? "").split(",").filter((id) => id !== "");
    return respond(ids, url, call);
  };
  return { urls, fetchJson };
}

function videosApi(items: Record<string, RawVideo>) {
  return fakeApi((ids) => {
    const found: RawVideo[] = [];
    for (const id of ids) {
      const item = items[id];
      if (item !== undefined) found.push(item);
    }
    return apiResponse(...found);
  });
}

function expectVideoRequest(url: string | undefined, ids: string[], apiKey: string): void {
  if (url === undefined) throw new Error("Нет запроса к API YouTube");
  const parsed = new URL(url);
  expect(`${parsed.origin}${parsed.pathname}`).toBe(API_BASE);
  expect(parsed.searchParams.get("part")).toBe("contentDetails,status");
  expect(parsed.searchParams.get("id")).toBe(ids.join(","));
  expect(parsed.searchParams.get("key")).toBe(apiKey);
}

function watchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

function listed(videoId: string, fields: Partial<YoutubeListed> = {}): YoutubeListed {
  return { videoId, title: "Вешние воды", author: "Иван Тургенев", topic: "classic", ...fields };
}

function expectShortLine(line: string): void {
  expect(line.trim()).not.toBe("");
  expect(line).not.toMatch(/[\r\n]/);
  expect(line.length).toBeLessThan(300);
}

const numberedId = (index: number): string => `vid${String(index).padStart(8, "0")}`;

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

async function seedEntry(slug: string, fields: Partial<typeof entries.$inferInsert> = {}) {
  const [entry] = await db
    .insert(entries)
    .values({
      slug,
      title: "Книга",
      author: "Иван Тургенев",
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

test("60 книг читаются двумя запросами по 50 видео", async () => {
  const books = Array.from({ length: 60 }, (_, index) =>
    listed(numberedId(index), { title: `Книга ${index + 1}` }),
  );
  const items: Record<string, RawVideo> = {};
  for (const book of books) {
    items[book.videoId] = apiVideo(book.videoId, { duration: "PT10M" });
  }
  const api = videosApi(items);

  const report = await collectYoutube(db, books, api.fetchJson, API_KEY, now);

  expect(report).toEqual({ added: 60, linked: 0, updated: 0, hidden: 0, skipped: 0, errors: [] });
  expect(api.urls).toHaveLength(2);
  expectVideoRequest(
    api.urls[0],
    books.slice(0, 50).map((book) => book.videoId),
    API_KEY,
  );
  expectVideoRequest(
    api.urls[1],
    books.slice(50).map((book) => book.videoId),
    API_KEY,
  );
  expect(await db.select().from(entries)).toHaveLength(60);
  expect(await db.select().from(links)).toHaveLength(60);
  expect(await db.select().from(episodes)).toHaveLength(60);
}, 30000);

test("непубличное, невстраиваемое, с ограничением региона, плохой или короткой длительностью видео не добавляются и дают строку ошибки", async () => {
  const okId = "okBook00001";
  const badIds = [
    "priv0000001",
    "unlist00001",
    "noEmbed0001",
    "embedMiss01",
    "regionBlk01",
    "regionAlw01",
    "badDur00001",
    "noDur000001",
    "short000001",
    "absent00001",
  ];
  const books = [okId, ...badIds].map((videoId, index) =>
    listed(videoId, { title: `Книга ${index + 1}` }),
  );
  const items: Record<string, RawVideo> = {
    [okId]: apiVideo(okId, { duration: "PT3M0S" }),
    priv0000001: apiVideo("priv0000001", { privacyStatus: "private" }),
    unlist00001: apiVideo("unlist00001", { privacyStatus: "unlisted" }),
    noEmbed0001: apiVideo("noEmbed0001", { embeddable: false }),
    embedMiss01: apiVideo("embedMiss01", { embeddable: null }),
    regionBlk01: apiVideo("regionBlk01", { regionRestriction: { blocked: ["RU"] } }),
    regionAlw01: apiVideo("regionAlw01", { regionRestriction: { allowed: ["RU"] } }),
    badDur00001: apiVideo("badDur00001", { duration: "два часа" }),
    noDur000001: apiVideo("noDur000001", { duration: null }),
    short000001: apiVideo("short000001", { duration: "PT2M59S" }),
  };
  const api = videosApi(items);

  const report = await collectYoutube(db, books, api.fetchJson, API_KEY, now);

  expect(report).toMatchObject({ added: 1, linked: 0, updated: 0, hidden: 0, skipped: 0 });
  expect(report.errors).toHaveLength(badIds.length);
  for (const line of report.errors) expectShortLine(line);
  for (const videoId of badIds) {
    expect(report.errors.some((line: string) => line.includes(videoId))).toBe(true);
  }
  expect(report.errors.some((line: string) => line.includes(okId))).toBe(false);

  const bookRows = await db.select().from(entries);
  expect(bookRows).toHaveLength(1);
  expect(bookRows[0]).toMatchObject({ title: "Книга 1", status: "published", kind: "audiobook" });
  expect(await db.select().from(links)).toMatchObject([{ url: watchUrl(okId) }]);
  expect(await db.select().from(episodes)).toMatchObject([{ key: okId }]);
}, 30000);

test("новая книга из сохранённого ответа: запись, ссылка и один опубликованный выпуск", async () => {
  const longId = "bk7Qw9RtY12";
  const shortId = "uQ3wE5rT7yU";
  const api = fakeApi(() => savedResponse());

  const report = await collectYoutube(
    db,
    [
      listed(longId, { title: "Вешние воды", author: "Иван Тургенев", narrator: "Иван Петров" }),
      listed(shortId, { title: "Дворянское гнездо", author: "Иван Тургенев", topic: "kids" }),
    ],
    api.fetchJson,
    API_KEY,
    now,
  );

  expect(report).toEqual({ added: 2, linked: 0, updated: 0, hidden: 0, skipped: 0, errors: [] });
  expect(api.urls).toHaveLength(1);
  expectVideoRequest(api.urls[0], [longId, shortId], API_KEY);
  expect(await db.select().from(sources)).toEqual([expect.objectContaining({ id: "youtube" })]);

  const bookRows = await db.select().from(entries).orderBy(entries.id);
  expect(bookRows).toHaveLength(2);
  const [first, second] = bookRows;
  if (first === undefined || second === undefined) throw new Error("нет книг");
  expect(bookRows).toMatchObject([
    {
      slug: "veshnie-vody",
      status: "published",
      kind: "audiobook",
      title: "Вешние воды",
      author: "Иван Тургенев",
      topicId: "classic",
      activities: [],
      addedOn: "2026-02-01",
    },
    {
      slug: "dvoryanskoe-gnezdo",
      status: "published",
      kind: "audiobook",
      title: "Дворянское гнездо",
      author: "Иван Тургенев",
      topicId: "kids",
      activities: [],
      addedOn: "2026-02-01",
    },
  ]);

  const linkRows = await db.select().from(links).orderBy(links.id);
  expect(linkRows).toEqual([
    expect.objectContaining({
      entryId: first.id,
      sourceId: "youtube",
      url: watchUrl(longId),
      narrator: "Иван Петров",
      durationMinutes: 121,
      position: 0,
      access: "free",
      hiddenAt: null,
      hiddenReason: null,
    }),
    expect.objectContaining({
      entryId: second.id,
      sourceId: "youtube",
      url: watchUrl(shortId),
      narrator: null,
      durationMinutes: 16,
      position: 0,
      access: "free",
      hiddenAt: null,
      hiddenReason: null,
    }),
  ]);
  for (const link of linkRows) expect(link.basis).not.toBeNull();

  const episodeRows = await db.select().from(episodes).orderBy(episodes.key);
  expect(episodeRows).toEqual([
    expect.objectContaining({
      entryId: first.id,
      key: longId,
      title: "Вешние воды",
      durationSeconds: 7265,
      url: watchUrl(longId),
      audioUrl: null,
      status: "published",
    }),
    expect.objectContaining({
      entryId: second.id,
      key: shortId,
      title: "Дворянское гнездо",
      durationSeconds: 935,
      url: watchUrl(shortId),
      audioUrl: null,
      status: "published",
    }),
  ]);
});

test("книга каталога получает ссылку YouTube и выпуск, а её поля и старые ссылки не меняются", async () => {
  await db.insert(sources).values({ id: "akniga", name: "Акнига", host: "akniga.org" });
  const first = await seedEntry("veshnie-vody", {
    title: "Вешние воды",
    author: "Тургенев Иван",
    note: "Заметка",
    activities: ["train"],
    sitting: "parts",
    ownerPick: true,
    addedOn: "2025-12-01",
  });
  const second = await seedEntry("dvoryanskoe-gnezdo", {
    title: "Дворянское гнездо",
    author: "Тургенев Иван",
    kind: "audio_drama",
    topicId: "kids",
  });
  await db.insert(links).values([
    {
      entryId: first.id,
      sourceId: "akniga",
      url: "https://akniga.org/veshnie-vody",
      position: 0,
      access: "free",
      basis: "platform_rules",
    },
    {
      entryId: first.id,
      sourceId: "akniga",
      url: "https://akniga.org/veshnie-vody-2",
      position: 3,
      access: "free",
      basis: "platform_rules",
    },
  ]);
  const entriesBefore = await db.select().from(entries).orderBy(entries.id);
  const linksBefore = await db.select().from(links).orderBy(links.id);

  const bookVideo = "linkBook001";
  const dramaVideo = "linkDrama01";
  const api = videosApi({
    [bookVideo]: apiVideo(bookVideo, { duration: "PT20M" }),
    [dramaVideo]: apiVideo(dramaVideo, { duration: "PT30M" }),
  });
  const report = await collectYoutube(
    db,
    [
      listed(bookVideo, {
        title: "Вешние воды",
        author: "Иван Тургенев",
        topic: "kids",
        narrator: "Пётр Чтец",
      }),
      listed(dramaVideo, {
        title: "Дворянское гнездо",
        author: "Тургенев Иван",
        topic: "classic",
      }),
    ],
    api.fetchJson,
    API_KEY,
    now,
  );

  expect(report).toEqual({ added: 0, linked: 2, updated: 0, hidden: 0, skipped: 0, errors: [] });
  expect(await db.select().from(entries).orderBy(entries.id)).toEqual(entriesBefore);

  const allLinks = await db.select().from(links).orderBy(links.id);
  expect(allLinks).toHaveLength(4);
  expect(allLinks.slice(0, 2)).toEqual(linksBefore);
  expect(allLinks.slice(2)).toMatchObject([
    {
      entryId: first.id,
      sourceId: "youtube",
      url: watchUrl(bookVideo),
      narrator: "Пётр Чтец",
      durationMinutes: 20,
      position: 4,
      access: "free",
      hiddenAt: null,
      hiddenReason: null,
    },
    {
      entryId: second.id,
      sourceId: "youtube",
      url: watchUrl(dramaVideo),
      narrator: null,
      durationMinutes: 30,
      position: 0,
      access: "free",
      hiddenAt: null,
      hiddenReason: null,
    },
  ]);

  const episodeRows = await db.select().from(episodes).orderBy(episodes.key);
  expect(episodeRows).toMatchObject([
    {
      entryId: first.id,
      key: bookVideo,
      title: "Вешние воды",
      durationSeconds: 1200,
      url: watchUrl(bookVideo),
      audioUrl: null,
      status: "published",
    },
    {
      entryId: second.id,
      key: dramaVideo,
      title: "Дворянское гнездо",
      durationSeconds: 1800,
      url: watchUrl(dramaVideo),
      audioUrl: null,
      status: "published",
    },
  ]);
});

test("повторный запуск ничего не меняет, новая длительность обновляет ссылку и выпуск", async () => {
  const videoId = "durBook0001";
  const books = [listed(videoId, { narrator: "Анна Чтец" })];
  const firstApi = videosApi({ [videoId]: apiVideo(videoId, { duration: "PT10M" }) });

  const firstReport = await collectYoutube(db, books, firstApi.fetchJson, API_KEY, now);
  expect(firstReport).toEqual({
    added: 1,
    linked: 0,
    updated: 0,
    hidden: 0,
    skipped: 0,
    errors: [],
  });
  const entriesBefore = await db.select().from(entries);
  const linksBefore = await db.select().from(links);
  const episodesBefore = await db.select().from(episodes);

  const secondApi = videosApi({ [videoId]: apiVideo(videoId, { duration: "PT10M" }) });
  const secondReport = await collectYoutube(db, books, secondApi.fetchJson, API_KEY, now);
  expect(secondReport).toEqual({
    added: 0,
    linked: 0,
    updated: 0,
    hidden: 0,
    skipped: 0,
    errors: [],
  });
  expect(await db.select().from(entries)).toEqual(entriesBefore);
  expect(await db.select().from(links)).toEqual(linksBefore);
  expect(await db.select().from(episodes)).toEqual(episodesBefore);

  const thirdApi = videosApi({ [videoId]: apiVideo(videoId, { duration: "PT12M" }) });
  const thirdReport = await collectYoutube(db, books, thirdApi.fetchJson, API_KEY, now);
  expect(thirdReport).toEqual({
    added: 0,
    linked: 0,
    updated: 1,
    hidden: 0,
    skipped: 0,
    errors: [],
  });
  expect(await db.select().from(entries)).toEqual(entriesBefore);
  const linkRows = await db.select().from(links);
  expect(linkRows).toHaveLength(1);
  expect(linkRows).toMatchObject([
    { url: watchUrl(videoId), narrator: "Анна Чтец", durationMinutes: 12 },
  ]);
  const episodeRows = await db.select().from(episodes);
  expect(episodeRows).toHaveLength(1);
  expect(episodeRows).toMatchObject([
    {
      key: videoId,
      title: "Вешние воды",
      durationSeconds: 720,
      url: watchUrl(videoId),
      audioUrl: null,
      status: "published",
    },
  ]);
});

test("отклонённая книга и скрытая владельцем ссылка пропускаются без изменений", async () => {
  const rejectedId = "rejBook0001";
  const hiddenId = "hidBook0001";
  await seedEntry("otkaz", {
    title: "Вешние воды",
    author: "Тургенев Иван",
    status: "rejected",
  });
  const hiddenBook = await seedEntry("skrytaya", {
    title: "Дворянское гнездо",
    author: "Тургенев Иван",
  });
  await db.insert(sources).values({ id: "youtube", name: "YouTube", host: "youtube.com" });
  await db.insert(links).values({
    entryId: hiddenBook.id,
    sourceId: "youtube",
    url: watchUrl(hiddenId),
    narrator: "Старый чтец",
    durationMinutes: 99,
    position: 0,
    access: "free",
    basis: "owner_decision",
    hiddenAt: now,
    hiddenReason: "Жалоба владельца",
  });
  await db.insert(episodes).values({
    entryId: hiddenBook.id,
    key: hiddenId,
    title: "Старая книга",
    durationSeconds: 600,
    url: watchUrl(hiddenId),
    audioUrl: null,
    status: "published",
  });
  const entriesBefore = await db.select().from(entries).orderBy(entries.id);
  const linksBefore = await db.select().from(links);
  const episodesBefore = await db.select().from(episodes);

  const api = videosApi({
    [rejectedId]: apiVideo(rejectedId, { duration: "PT20M" }),
    [hiddenId]: apiVideo(hiddenId, { duration: "PT30M" }),
  });
  const report = await collectYoutube(
    db,
    [
      listed(rejectedId, { title: "Вешние воды", author: "Иван Тургенев" }),
      listed(hiddenId, { title: "Дворянское гнездо", author: "Иван Тургенев" }),
    ],
    api.fetchJson,
    API_KEY,
    now,
  );

  expect(report).toEqual({ added: 0, linked: 0, updated: 0, hidden: 0, skipped: 2, errors: [] });
  expect(await db.select().from(entries).orderBy(entries.id)).toEqual(entriesBefore);
  expect(await db.select().from(links)).toEqual(linksBefore);
  expect(await db.select().from(episodes)).toEqual(episodesBefore);
});

test("пропавшее, приватное, невстраиваемое или ограниченное регионом видео скрывает ссылку и не возвращается", async () => {
  const goneId = "gone0000001";
  const privateId = "nowPriv0001";
  const noEmbedId = "noEmbedNow1";
  const regionId = "regBlock001";
  const ids = [goneId, privateId, noEmbedId, regionId];
  const books = ids.map((videoId, index) => listed(videoId, { title: `Книга ${index + 1}` }));
  const firstItems: Record<string, RawVideo> = {};
  for (const videoId of ids) firstItems[videoId] = apiVideo(videoId, { duration: "PT10M" });
  const firstApi = videosApi(firstItems);

  const firstReport = await collectYoutube(db, books, firstApi.fetchJson, API_KEY, now);
  expect(firstReport).toEqual({
    added: 4,
    linked: 0,
    updated: 0,
    hidden: 0,
    skipped: 0,
    errors: [],
  });

  const later = new Date("2026-03-01T10:00:00Z");
  const secondApi = videosApi({
    [privateId]: apiVideo(privateId, { privacyStatus: "private" }),
    [noEmbedId]: apiVideo(noEmbedId, { embeddable: false }),
    [regionId]: apiVideo(regionId, { regionRestriction: { blocked: ["RU"] } }),
  });
  const secondReport = await collectYoutube(db, books, secondApi.fetchJson, API_KEY, later);
  expect(secondReport).toEqual({
    added: 0,
    linked: 0,
    updated: 0,
    hidden: 4,
    skipped: 0,
    errors: [],
  });

  const hiddenRows = await db.select().from(links).orderBy(links.id);
  expect(hiddenRows).toHaveLength(4);
  for (const row of hiddenRows) {
    expect(row.hiddenAt?.toISOString()).toBe(later.toISOString());
    expect(row.hiddenReason?.trim().length ?? 0).toBeGreaterThan(0);
  }

  const restoredItems: Record<string, RawVideo> = {};
  for (const videoId of ids) restoredItems[videoId] = apiVideo(videoId, { duration: "PT10M" });
  const thirdApi = videosApi(restoredItems);
  const thirdReport = await collectYoutube(
    db,
    books,
    thirdApi.fetchJson,
    API_KEY,
    new Date("2026-04-01T10:00:00Z"),
  );
  expect(thirdReport).toEqual({
    added: 0,
    linked: 0,
    updated: 0,
    hidden: 0,
    skipped: 4,
    errors: [],
  });
  expect(await db.select().from(links).orderBy(links.id)).toEqual(hiddenRows);
  expect(await db.select().from(entries)).toHaveLength(4);
  expect(await db.select().from(episodes)).toHaveLength(4);
});

test("сбой одной партии не скрывает и не меняет её записи, другая партия работает, ключ не попадает в ошибки", async () => {
  const oldBooks = Array.from({ length: 50 }, (_, index) =>
    listed(numberedId(index), { title: `Старая книга ${index + 1}` }),
  );
  const newBooks = Array.from({ length: 10 }, (_, index) =>
    listed(numberedId(index + 50), { title: `Новая книга ${index + 1}` }),
  );
  const oldItems: Record<string, RawVideo> = {};
  for (const book of oldBooks) oldItems[book.videoId] = apiVideo(book.videoId);
  const firstApi = videosApi(oldItems);

  const firstReport = await collectYoutube(db, oldBooks, firstApi.fetchJson, API_KEY, now);
  expect(firstReport).toEqual({
    added: 50,
    linked: 0,
    updated: 0,
    hidden: 0,
    skipped: 0,
    errors: [],
  });
  const oldLinksBefore = await db.select().from(links).orderBy(links.id);

  const newItems: Record<string, RawVideo> = {};
  for (const book of newBooks) {
    newItems[book.videoId] = apiVideo(book.videoId, { duration: "PT20M" });
  }
  const secondApi = fakeApi((ids, url, call) => {
    if (call === 0) throw new Error(`HTTP 500, ключ ${API_KEY}, адрес ${url}`);
    const found: RawVideo[] = [];
    for (const id of ids) {
      const item = newItems[id];
      if (item !== undefined) found.push(item);
    }
    return apiResponse(...found);
  });
  const secondReport = await collectYoutube(
    db,
    [...oldBooks, ...newBooks],
    secondApi.fetchJson,
    API_KEY,
    now,
  );

  expect(secondApi.urls).toHaveLength(2);
  expectVideoRequest(
    secondApi.urls[0],
    oldBooks.map((book) => book.videoId),
    API_KEY,
  );
  expectVideoRequest(
    secondApi.urls[1],
    newBooks.map((book) => book.videoId),
    API_KEY,
  );
  expect(secondReport).toMatchObject({
    added: 10,
    linked: 0,
    updated: 0,
    hidden: 0,
    skipped: 0,
  });
  expect(secondReport.errors).toHaveLength(1);
  for (const line of secondReport.errors) {
    expectShortLine(line);
    expect(line).not.toContain(API_KEY);
  }

  const allLinks = await db.select().from(links).orderBy(links.id);
  expect(allLinks).toHaveLength(60);
  expect(allLinks.slice(0, 50)).toEqual(oldLinksBefore);
  expect(allLinks.slice(0, 50).every((link) => link.hiddenAt === null)).toBe(true);
  expect(
    allLinks.slice(50).every((link) => link.durationMinutes === 20 && link.hiddenAt === null),
  ).toBe(true);
  expect(await db.select().from(entries)).toHaveLength(60);
  expect(await db.select().from(episodes)).toHaveLength(60);

  const brokenApi = fakeApi((_ids, url) => {
    throw new Error(`HTTP 500, ключ ${API_KEY}, адрес ${url}`);
  });
  const brokenReport = await collectYoutube(
    db,
    [...oldBooks, ...newBooks],
    brokenApi.fetchJson,
    API_KEY,
    now,
  );
  expect(brokenApi.urls).toHaveLength(2);
  expect(brokenReport).toMatchObject({
    added: 0,
    linked: 0,
    updated: 0,
    hidden: 0,
    skipped: 0,
  });
  expect(brokenReport.errors).toHaveLength(2);
  for (const line of brokenReport.errors) {
    expectShortLine(line);
    expect(line).not.toContain(API_KEY);
  }
  expect(await db.select().from(entries)).toHaveLength(60);
  expect(await db.select().from(links).orderBy(links.id)).toEqual(allLinks);
  expect(await db.select().from(episodes)).toHaveLength(60);
}, 30000);

test("неверные строки списка дают ошибку и не запрашиваются", async () => {
  const validId = "ok_-0000001";
  const books: YoutubeListed[] = [
    listed("short", { title: "Книга 1" }),
    listed("tooLongId012", { title: "Книга 2" }),
    listed("badChar!001", { title: "Книга 3" }),
    listed("плохое00001", { title: "Книга 4" }),
    listed(validId, { title: "" }),
    listed(validId, { title: "   " }),
    listed(validId, { author: "" }),
    listed(validId, { author: " \t " }),
    listed(validId, { title: "Живая книга" }),
  ];
  const api = videosApi({ [validId]: apiVideo(validId, { duration: "PT20M" }) });

  const report = await collectYoutube(db, books, api.fetchJson, API_KEY, now);

  expect(report).toMatchObject({ added: 1, linked: 0, updated: 0, hidden: 0, skipped: 0 });
  expect(report.errors).toHaveLength(8);
  for (const line of report.errors) expectShortLine(line);
  expect(api.urls).toHaveLength(1);
  expectVideoRequest(api.urls[0], [validId], API_KEY);

  const bookRows = await db.select().from(entries);
  expect(bookRows).toHaveLength(1);
  expect(bookRows[0]).toMatchObject({ title: "Живая книга", author: "Иван Тургенев" });
  expect(await db.select().from(links)).toMatchObject([
    { url: watchUrl(validId), durationMinutes: 20 },
  ]);
  expect(await db.select().from(episodes)).toMatchObject([
    { key: validId, title: "Живая книга", durationSeconds: 1200 },
  ]);
});
