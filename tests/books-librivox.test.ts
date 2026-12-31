import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test } from "vitest";
import { collectLibrivox, type LibrivoxListed } from "@/books/collect-librivox";
import { librivoxApiUrl, parseLibrivoxBook } from "@/books/librivox";
import { librivoxChapters } from "@/books/librivox-queries";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { entries, episodes, links, sources, topics } from "@/db/schema";

const now = new Date("2026-02-01T12:00:00Z");

interface RawReader {
  display_name?: string;
}

interface RawSection {
  section_number?: string | number;
  title?: string;
  listen_url?: string;
  playtime?: string | number;
  readers?: RawReader[];
}

interface RawBook {
  id?: string;
  url_librivox?: string;
  sections?: RawSection[];
}

function savedResponse(): unknown {
  return JSON.parse(readFileSync("tests/fixtures/librivox-10422.json", "utf8"));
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

function apiResponse(id: string, fields: Partial<RawBook> = {}) {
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

test("адрес API LibriVox собирается из id книги", () => {
  expect(librivoxApiUrl("10422")).toBe(
    "https://librivox.org/api/feed/audiobooks/?id=10422&format=json&extended=1",
  );
});

test("сохранённый ответ LibriVox разбирается в книгу, чтеца и главы", () => {
  const book = parseLibrivoxBook(savedResponse());
  expect(book).toMatchObject({
    id: "10422",
    url: "https://librivox.org/by-ivan-turgenev/",
    narrator: "tovarisch",
    durationMinutes: 319,
  });
  expect(book.chapters).toHaveLength(18);
  expect(book.chapters[0]).toEqual({
    number: 1,
    title: "Главы I-III",
    audioUrl:
      "https://www.archive.org/download/veshnie_vody_1607_librivox/veshniyevody_01_turgenev_64kb.mp3",
    durationSeconds: 1101,
  });
  expect(book.chapters[17]).toMatchObject({
    number: 18,
    title: "Главы XLIII-XLIV",
    durationSeconds: 1038,
  });
  expect(book.chapters.reduce((sum, chapter) => sum + (chapter.durationSeconds ?? 0), 0)).toBe(
    19143,
  );
});

test("главы сортируются по номеру, заголовок только кириллицей, ссылки чинятся на https", () => {
  const book = parseLibrivoxBook(
    apiResponse("7", {
      url_librivox: "http://librivox.org/book/",
      sections: [
        section(10, {
          title: "  Глава десятая  ",
          listen_url: "http://www.archive.org/download/book/10.mp3",
          playtime: "100",
        }),
        section(2, {
          title: "Chapter 2",
          listen_url: "https://archive.org/download/book/2.mp3",
          playtime: "110",
        }),
        section(1, { title: "   ", playtime: "0" }),
      ],
    }),
  );
  expect(book.url).toBe("https://librivox.org/book/");
  expect(book.chapters).toEqual([
    {
      number: 1,
      title: "Часть 1",
      audioUrl: "https://archive.org/download/book/1.mp3",
      durationSeconds: null,
    },
    {
      number: 2,
      title: "Часть 2",
      audioUrl: "https://archive.org/download/book/2.mp3",
      durationSeconds: 110,
    },
    {
      number: 10,
      title: "Глава десятая",
      audioUrl: "https://www.archive.org/download/book/10.mp3",
      durationSeconds: 100,
    },
  ]);
  expect(book.durationMinutes).toBeNull();
  expect(book.narrator).toBe("Анна");
});

test("длительность книги округляется, а без длины главы остаётся пустой", () => {
  const full = parseLibrivoxBook(
    apiResponse("8", {
      sections: [section(1, { playtime: "100" }), section(2, { playtime: "110" })],
    }),
  );
  expect(full.durationMinutes).toBe(4);

  const partial = parseLibrivoxBook(
    apiResponse("9", {
      sections: [
        section(1, { playtime: "100" }),
        section(2, { playtime: "0" }),
        section(3, { playtime: undefined }),
      ],
    }),
  );
  expect(partial.durationMinutes).toBeNull();
  expect(partial.chapters.map((chapter) => chapter.durationSeconds)).toEqual([100, null, null]);
});

test("чтецы: от одного до трёх имён, больше — «Несколько чтецов», без чтецов — пусто", () => {
  const readers = (...names: string[]) => names.map((display_name) => ({ display_name }));
  const one = parseLibrivoxBook(
    apiResponse("11", {
      sections: [
        section(1, { readers: readers("Анна") }),
        section(2, { readers: readers("Анна") }),
      ],
    }),
  );
  expect(one.narrator).toBe("Анна");

  const two = parseLibrivoxBook(
    apiResponse("12", {
      sections: [
        section(1, { readers: readers("Анна", "Борис") }),
        section(2, { readers: readers("Борис") }),
      ],
    }),
  );
  expect(two.narrator).toBe("Анна, Борис");

  const three = parseLibrivoxBook(
    apiResponse("13", {
      sections: [section(1, { readers: readers("Анна", "Борис", "Вера") })],
    }),
  );
  expect(three.narrator).toBe("Анна, Борис, Вера");

  const many = parseLibrivoxBook(
    apiResponse("14", {
      sections: [section(1, { readers: readers("Анна", "Борис", "Вера", "Глеб") })],
    }),
  );
  expect(many.narrator).toBe("Несколько чтецов");

  const none = parseLibrivoxBook(
    apiResponse("15", {
      sections: [section(1, { readers: [] }), section(2, { readers: [] })],
    }),
  );
  expect(none.narrator).toBeNull();
});

test("кривая форма, пустые главы и чужие адреса отклоняются целиком", () => {
  expect(() => parseLibrivoxBook(null)).toThrow(Error);
  expect(() => parseLibrivoxBook({})).toThrow(Error);
  expect(() => parseLibrivoxBook({ books: [] })).toThrow(Error);
  expect(() => parseLibrivoxBook({ books: [null] })).toThrow(Error);
  expect(() => parseLibrivoxBook(apiResponse("20", { sections: [] }))).toThrow(Error);
  expect(() => parseLibrivoxBook(apiResponse("20", { sections: undefined }))).toThrow(Error);
  expect(() => parseLibrivoxBook(apiResponse("20", { url_librivox: undefined }))).toThrow(Error);
  expect(() =>
    parseLibrivoxBook(apiResponse("20", { url_librivox: "https://example.org/book" })),
  ).toThrow(Error);
  expect(() =>
    parseLibrivoxBook(
      apiResponse("20", {
        sections: [section(1, { listen_url: "https://example.org/audio.mp3" })],
      }),
    ),
  ).toThrow(Error);
  expect(() =>
    parseLibrivoxBook(
      apiResponse("20", {
        sections: [
          section(1, { listen_url: "https://archive.org/download/book/1.mp3" }),
          section(2, { listen_url: "https://archive.org.example.org/download/book/2.mp3" }),
        ],
      }),
    ),
  ).toThrow(Error);
});

function apiSource(responses: Record<string, unknown>) {
  const events: string[] = [];
  const urls: string[] = [];
  return {
    events,
    urls,
    fetchJson: async (url: string) => {
      urls.push(url);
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

function listed(id: string, fields: Partial<LibrivoxListed> = {}): LibrivoxListed {
  return { id, title: "Вешние воды", author: "Иван Тургенев", topic: "classic", ...fields };
}

test("новая книга: запись, источник, ссылка и главы по сохранённому ответу", async () => {
  const api = apiSource({ "10422": savedResponse() });
  const report = await collectLibrivox(
    db,
    [listed("10422", { title: "Вешние воды" })],
    api.fetchJson,
    api.pause,
    now,
  );
  expect(report).toEqual({ added: 1, linked: 0, updated: 0, skipped: 0, errors: [] });
  expect(api.urls).toEqual([librivoxApiUrl("10422")]);
  expect(await db.select().from(sources)).toEqual([
    { id: "librivox", name: "LibriVox", host: "librivox.org" },
  ]);

  const books = await db.select().from(entries);
  expect(books).toHaveLength(1);
  const book = books[0];
  if (!book) throw new Error("нет книги");
  expect(book).toMatchObject({
    slug: "veshnie-vody",
    status: "published",
    kind: "audiobook",
    title: "Вешние воды",
    author: "Иван Тургенев",
    topicId: "classic",
    activities: [],
    sitting: "parts",
    addedOn: "2026-02-01",
  });

  expect(await db.select().from(links)).toEqual([
    expect.objectContaining({
      entryId: book.id,
      sourceId: "librivox",
      url: "https://librivox.org/by-ivan-turgenev/",
      access: "free",
      basis: "public_domain",
      narrator: "tovarisch",
      durationMinutes: 319,
      position: 0,
      hiddenAt: null,
      hiddenReason: null,
    }),
  ]);

  const chapters = await db.select().from(episodes).orderBy(episodes.key);
  expect(chapters).toHaveLength(18);
  expect(chapters[0]).toMatchObject({
    entryId: book.id,
    key: "librivox:10422:001",
    title: "Главы I-III",
    durationSeconds: 1101,
    url: "https://librivox.org/by-ivan-turgenev/",
    audioUrl:
      "https://www.archive.org/download/veshnie_vody_1607_librivox/veshniyevody_01_turgenev_64kb.mp3",
    status: "published",
    publishedAt: null,
  });
  expect(chapters[17]).toMatchObject({
    entryId: book.id,
    key: "librivox:10422:018",
    title: "Главы XLIII-XLIV",
    durationSeconds: 1038,
  });
});

test("посадка зависит от длины: час, части или неизвестно; тема из списка", async () => {
  const api = apiSource({
    "101": apiResponse("101", {
      sections: [
        section(1, { title: "Полчаса", playtime: "1800" }),
        section(2, { title: "Ещё полчаса", playtime: "1800" }),
      ],
    }),
    "102": apiResponse("102", {
      sections: [section(1, { title: "Час и минута", playtime: "3660" })],
    }),
    "103": apiResponse("103", {
      sections: [section(1, { title: "Без длины", playtime: undefined })],
    }),
  });
  const report = await collectLibrivox(
    db,
    [
      listed("101", { title: "Ровно час" }),
      listed("102", { title: "Час с минутой" }),
      listed("103", { title: "Без длины", topic: "kids" }),
    ],
    api.fetchJson,
    api.pause,
    now,
  );
  expect(report).toEqual({ added: 3, linked: 0, updated: 0, skipped: 0, errors: [] });
  const books = await db.select().from(entries).orderBy(entries.id);
  expect(books).toMatchObject([
    { title: "Ровно час", sitting: "hour", topicId: "classic" },
    { title: "Час с минутой", sitting: "parts", topicId: "classic" },
    { title: "Без длины", sitting: null, topicId: "kids" },
  ]);
  const linkRows = await db.select().from(links).orderBy(links.id);
  expect(linkRows.map((row) => row.durationMinutes)).toEqual([60, 61, null]);
});

test("без даты день добавления берётся сегодняшний", async () => {
  const api = apiSource({ "95": apiResponse("95") });
  const before = new Date().toISOString().slice(0, 10);
  await collectLibrivox(db, [listed("95", { title: "Книга дня" })], api.fetchJson, api.pause);
  const after = new Date().toISOString().slice(0, 10);
  const books = await db.select().from(entries);
  expect(books).toHaveLength(1);
  expect([before, after]).toContain(books[0]?.addedOn);
});

test("та же книга в каталоге получает ссылку после существующих", async () => {
  await db.insert(sources).values({ id: "akniga", name: "Акнига", host: "akniga.org" });
  const [audiobook] = await db
    .insert(entries)
    .values({
      slug: "veshnie-vody",
      title: "Вешние воды",
      author: "Тургенев Иван",
      kind: "audiobook",
      status: "published",
      topicId: "classic",
      activities: [],
    })
    .returning();
  const [drama] = await db
    .insert(entries)
    .values({
      slug: "dvoryanskoe-gnezdo",
      title: "Дворянское гнездо",
      author: "Тургенев Иван",
      kind: "audio_drama",
      status: "published",
      topicId: "classic",
      activities: [],
    })
    .returning();
  if (!audiobook || !drama) throw new Error("нет записей");
  await db.insert(links).values([
    {
      entryId: audiobook.id,
      sourceId: "akniga",
      url: "https://akniga.org/veshnie-vody",
      position: 0,
      access: "free",
      basis: "platform_rules",
    },
    {
      entryId: audiobook.id,
      sourceId: "akniga",
      url: "https://akniga.org/veshnie-vody-2",
      position: 3,
      access: "free",
      basis: "platform_rules",
    },
  ]);
  const originals = await db.select().from(links).orderBy(links.id);

  const api = apiSource({
    "41": apiResponse("41", { sections: [section(1, { title: "Глава первая" })] }),
    "42": apiResponse("42", { sections: [section(1, { title: "Сцена первая" })] }),
  });
  const report = await collectLibrivox(
    db,
    [
      listed("41", { title: "ВЕШНИЕ ВОДЫ", author: "Иван Тургенев" }),
      listed("42", { title: "Дворянское гнездо", author: "Тургенев Иван" }),
    ],
    api.fetchJson,
    api.pause,
    now,
  );
  expect(report).toEqual({ added: 0, linked: 2, updated: 0, skipped: 0, errors: [] });
  expect(await db.select().from(entries)).toHaveLength(2);

  const allLinks = await db.select().from(links).orderBy(links.id);
  expect(allLinks.slice(0, 2)).toEqual(originals);
  expect(allLinks.slice(2)).toMatchObject([
    {
      entryId: audiobook.id,
      sourceId: "librivox",
      url: "https://librivox.org/book-41/",
      position: 4,
      narrator: "Анна",
      durationMinutes: 1,
      access: "free",
      basis: "public_domain",
    },
    {
      entryId: drama.id,
      sourceId: "librivox",
      url: "https://librivox.org/book-42/",
      position: 0,
      narrator: "Анна",
      durationMinutes: 1,
      access: "free",
      basis: "public_domain",
    },
  ]);
});

test("отклонённая запись пропускается, ничего не записывается", async () => {
  const [rejected] = await db
    .insert(entries)
    .values({
      slug: "otkaz",
      title: "Вешние воды",
      author: "Тургенев Иван",
      kind: "audiobook",
      status: "rejected",
      topicId: "classic",
      activities: [],
    })
    .returning();
  if (!rejected) throw new Error("нет записи");
  const api = apiSource({ "43": apiResponse("43") });
  const report = await collectLibrivox(db, [listed("43")], api.fetchJson, api.pause, now);
  expect(report).toEqual({ added: 0, linked: 0, updated: 0, skipped: 1, errors: [] });
  expect(await db.select().from(entries)).toEqual([rejected]);
  expect(await db.select().from(links)).toEqual([]);
  expect(await db.select().from(episodes)).toEqual([]);
});

test("скрытая ссылка LibriVox пропускается и не меняется", async () => {
  await db.insert(sources).values({ id: "librivox", name: "LibriVox", host: "librivox.org" });
  const [book] = await db
    .insert(entries)
    .values({
      slug: "veshnie-vody",
      title: "Вешние воды",
      author: "Тургенев Иван",
      kind: "audiobook",
      status: "published",
      topicId: "classic",
      activities: [],
    })
    .returning();
  if (!book) throw new Error("нет книги");
  await db.insert(links).values({
    entryId: book.id,
    sourceId: "librivox",
    url: "https://librivox.org/book-51/",
    narrator: "Старый чтец",
    durationMinutes: 99,
    position: 0,
    access: "free",
    basis: "public_domain",
    hiddenAt: now,
    hiddenReason: "Жалоба",
  });
  await db.insert(episodes).values({
    entryId: book.id,
    key: "librivox:51:001",
    title: "Старая глава",
    durationSeconds: 10,
    url: "https://librivox.org/book-51/",
    audioUrl: "https://archive.org/download/old/1.mp3",
    status: "published",
  });
  const linksBefore = await db.select().from(links);
  const episodesBefore = await db.select().from(episodes);

  const api = apiSource({
    "51": apiResponse("51", {
      sections: [section(1, { title: "Новая глава", playtime: "600" })],
    }),
  });
  const report = await collectLibrivox(
    db,
    [listed("51", { title: "ВЕШНИЕ ВОДЫ", author: "Тургенев Иван" })],
    api.fetchJson,
    api.pause,
    now,
  );
  expect(report).toEqual({ added: 0, linked: 0, updated: 0, skipped: 1, errors: [] });
  expect(await db.select().from(links)).toEqual(linksBefore);
  expect(await db.select().from(episodes)).toEqual(episodesBefore);
});

test("видимая ссылка обновляет чтеца, длительность и главы, убранные главы удаляются", async () => {
  await db.insert(sources).values({ id: "librivox", name: "LibriVox", host: "librivox.org" });
  const [book] = await db
    .insert(entries)
    .values({
      slug: "veshnie-vody",
      title: "Вешние воды",
      author: "Тургенев Иван",
      kind: "audiobook",
      status: "published",
      topicId: "classic",
      activities: [],
    })
    .returning();
  if (!book) throw new Error("нет книги");
  const url = "https://librivox.org/book-61/";
  const other = "https://librivox.org/book-62/";
  await db.insert(links).values([
    {
      entryId: book.id,
      sourceId: "librivox",
      url,
      narrator: "Старый чтец",
      durationMinutes: 99,
      position: 2,
      access: "free",
      basis: "public_domain",
    },
    {
      entryId: book.id,
      sourceId: "librivox",
      url: other,
      narrator: "Другой чтец",
      durationMinutes: 5,
      position: 3,
      access: "free",
      basis: "public_domain",
    },
  ]);
  await db.insert(episodes).values([
    {
      entryId: book.id,
      key: "librivox:61:001",
      title: "Старая первая",
      durationSeconds: 60,
      url,
      audioUrl: "https://archive.org/download/old/1.mp3",
      status: "published",
    },
    {
      entryId: book.id,
      key: "librivox:61:002",
      title: "Лишняя",
      durationSeconds: 60,
      url,
      audioUrl: "https://archive.org/download/old/2.mp3",
      status: "published",
    },
    {
      entryId: book.id,
      key: "librivox:61:003",
      title: "Старая третья",
      durationSeconds: 60,
      url,
      audioUrl: "https://archive.org/download/old/3.mp3",
      status: "published",
    },
    {
      entryId: book.id,
      key: "librivox:62:001",
      title: "Чужая глава",
      durationSeconds: 60,
      url: other,
      audioUrl: "https://archive.org/download/other/1.mp3",
      status: "published",
    },
  ]);

  const api = apiSource({
    "61": apiResponse("61", {
      sections: [
        section(3, {
          title: "Новая третья",
          playtime: "300",
          listen_url: "https://archive.org/download/new/3.mp3",
          readers: [{ display_name: "Борис" }],
        }),
        section(1, {
          title: "Новая первая",
          playtime: "120",
          listen_url: "https://archive.org/download/new/1.mp3",
          readers: [{ display_name: "Борис" }],
        }),
      ],
    }),
  });
  const report = await collectLibrivox(
    db,
    [listed("61", { title: "Вешние воды", author: "Тургенев Иван" })],
    api.fetchJson,
    api.pause,
    now,
  );
  expect(report).toEqual({ added: 0, linked: 0, updated: 1, skipped: 0, errors: [] });

  const linkRows = await db.select().from(links).orderBy(links.id);
  expect(linkRows).toHaveLength(2);
  expect(linkRows[0]).toMatchObject({
    url,
    narrator: "Борис",
    durationMinutes: 7,
    position: 2,
  });
  expect(linkRows[1]).toMatchObject({
    url: other,
    narrator: "Другой чтец",
    durationMinutes: 5,
    position: 3,
  });

  const chapterRows = await db.select().from(episodes).orderBy(episodes.key);
  expect(chapterRows).toEqual([
    expect.objectContaining({
      key: "librivox:61:001",
      title: "Новая первая",
      durationSeconds: 120,
      url,
      audioUrl: "https://archive.org/download/new/1.mp3",
      status: "published",
      publishedAt: null,
    }),
    expect.objectContaining({
      key: "librivox:61:003",
      title: "Новая третья",
      durationSeconds: 300,
      url,
      audioUrl: "https://archive.org/download/new/3.mp3",
      status: "published",
      publishedAt: null,
    }),
    expect.objectContaining({
      key: "librivox:62:001",
      title: "Чужая глава",
      durationSeconds: 60,
      url: other,
      audioUrl: "https://archive.org/download/other/1.mp3",
    }),
  ]);

  const eventsBefore = api.events.length;
  const again = await collectLibrivox(
    db,
    [listed("61", { title: "Вешние воды", author: "Тургенев Иван" })],
    api.fetchJson,
    api.pause,
    now,
  );
  expect(again).toMatchObject({ added: 0, linked: 0, skipped: 0, errors: [] });
  expect(api.events.slice(eventsBefore)).toEqual(["fetch:61"]);
  expect(await db.select().from(links)).toHaveLength(2);
  expect(await db.select().from(episodes)).toHaveLength(3);
});

test("две записи одной книги в списке дают одну запись, две ссылки и раздельные главы", async () => {
  const firstUrl = "https://librivox.org/book-71/";
  const secondUrl = "https://librivox.org/book-72/";
  const api = apiSource({
    "71": apiResponse("71", { sections: [section(1, { title: "Глава первая" })] }),
    "72": apiResponse("72", { sections: [section(1, { title: "Другая первая" })] }),
  });
  const report = await collectLibrivox(
    db,
    [
      listed("71", { title: "Вешние воды", author: "Иван Тургенев" }),
      listed("72", { title: "вешние воды!", author: "Тургенев Иван" }),
    ],
    api.fetchJson,
    api.pause,
    now,
  );
  expect(report).toEqual({ added: 1, linked: 1, updated: 0, skipped: 0, errors: [] });

  const books = await db.select().from(entries);
  expect(books).toHaveLength(1);
  const book = books[0];
  if (!book) throw new Error("нет книги");
  expect(book).toMatchObject({ title: "Вешние воды", author: "Иван Тургенев" });

  const linkRows = await db.select().from(links).orderBy(links.position);
  expect(linkRows).toMatchObject([
    {
      entryId: book.id,
      url: firstUrl,
      position: 0,
      narrator: "Анна",
      durationMinutes: 1,
    },
    {
      entryId: book.id,
      url: secondUrl,
      position: 1,
      narrator: "Анна",
      durationMinutes: 1,
    },
  ]);

  const chapterRows = await db.select().from(episodes).orderBy(episodes.key);
  expect(chapterRows).toHaveLength(2);
  expect(chapterRows).toMatchObject([
    {
      entryId: book.id,
      key: "librivox:71:001",
      title: "Глава первая",
      url: firstUrl,
      audioUrl: "https://archive.org/download/book/1.mp3",
    },
    {
      entryId: book.id,
      key: "librivox:72:001",
      title: "Другая первая",
      url: secondUrl,
      audioUrl: "https://archive.org/download/book/1.mp3",
    },
  ]);
});

test("сбой загрузки или разбора одной книги не мешает остальным и ничего не пишет", async () => {
  const api = apiSource({
    "81": apiResponse("81", { sections: [section(1, { title: "Живая глава" })] }),
    "82": new Error("сеть недоступна"),
    "83": apiResponse("83", { sections: [] }),
  });
  const report = await collectLibrivox(
    db,
    [
      listed("82", { title: "Сбой сети" }),
      listed("81", { title: "Живая" }),
      listed("83", { title: "Пустые главы" }),
    ],
    api.fetchJson,
    api.pause,
    now,
  );
  expect(report.added).toBe(1);
  expect(report.linked).toBe(0);
  expect(report.updated).toBe(0);
  expect(report.skipped).toBe(0);
  expect(report.errors).toHaveLength(2);
  expect(report.errors.some((line) => line.includes("82"))).toBe(true);
  expect(report.errors.some((line) => line.includes("83"))).toBe(true);
  for (const line of report.errors) {
    expect(line).not.toMatch(/[\r\n]/);
    expect(line.trim()).not.toBe("");
    expect(line.length).toBeLessThan(300);
  }
  expect(await db.select().from(entries)).toMatchObject([{ title: "Живая" }]);
  expect(await db.select().from(links)).toMatchObject([{ url: "https://librivox.org/book-81/" }]);
  expect(await db.select().from(episodes)).toMatchObject([{ key: "librivox:81:001" }]);
});

test("пауза вызывается между запросами, но не перед первым", async () => {
  const api = apiSource({
    "91": apiResponse("91"),
    "92": apiResponse("92"),
    "93": apiResponse("93"),
  });
  await collectLibrivox(
    db,
    [
      listed("91", { title: "Первая" }),
      listed("92", { title: "Вторая" }),
      listed("93", { title: "Третья" }),
    ],
    api.fetchJson,
    api.pause,
    now,
  );
  expect(api.events).toEqual(["fetch:91", "pause", "fetch:92", "pause", "fetch:93"]);
  expect(api.urls).toEqual([librivoxApiUrl("91"), librivoxApiUrl("92"), librivoxApiUrl("93")]);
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

test("главы и чтец берутся из первой видимой ссылки LibriVox по порядку", async () => {
  await db.insert(sources).values([
    { id: "akniga", name: "Акнига", host: "akniga.org" },
    { id: "librivox", name: "LibriVox", host: "librivox.org" },
  ]);
  const book = await seedEntry("veshnie-vody");
  const hiddenUrl = "https://librivox.org/hidden/";
  const mainUrl = "https://librivox.org/main/";
  const secondUrl = "https://librivox.org/second/";
  await db.insert(links).values([
    {
      entryId: book.id,
      sourceId: "akniga",
      url: "https://akniga.org/veshnie-vody",
      position: 0,
      access: "free",
      basis: "platform_rules",
    },
    {
      entryId: book.id,
      sourceId: "librivox",
      url: hiddenUrl,
      narrator: "Скрытый",
      position: 1,
      access: "free",
      basis: "public_domain",
      hiddenAt: now,
      hiddenReason: "Жалоба",
    },
    {
      entryId: book.id,
      sourceId: "librivox",
      url: mainUrl,
      narrator: "Анна, Борис",
      position: 2,
      access: "free",
      basis: "public_domain",
    },
    {
      entryId: book.id,
      sourceId: "librivox",
      url: secondUrl,
      narrator: "Второй",
      position: 3,
      access: "free",
      basis: "public_domain",
    },
  ]);
  const row = (key: string, title: string, durationSeconds: number | null, url: string) => ({
    entryId: book.id,
    key,
    title,
    durationSeconds,
    url,
    audioUrl: `https://archive.org/download/${key.replace(/:/g, "/")}.mp3`,
    status: "published" as const,
  });
  await db
    .insert(episodes)
    .values([
      row("librivox:10422:010", "Десятая", 300, mainUrl),
      row("librivox:10422:002", "Вторая", null, mainUrl),
      row("librivox:10422:001", "Первая", 60, mainUrl),
      row("librivox:99:001", "Скрытая глава", 60, hiddenUrl),
      row("librivox:77:001", "Вторая запись", 60, secondUrl),
    ]);

  expect(await librivoxChapters(db, "veshnie-vody")).toEqual({
    narrator: "Анна, Борис",
    chapters: [
      {
        id: expect.any(Number),
        title: "Первая",
        audioUrl: "https://archive.org/download/librivox/10422/001.mp3",
        durationSeconds: 60,
        pageUrl: mainUrl,
      },
      {
        id: expect.any(Number),
        title: "Вторая",
        audioUrl: "https://archive.org/download/librivox/10422/002.mp3",
        durationSeconds: null,
        pageUrl: mainUrl,
      },
      {
        id: expect.any(Number),
        title: "Десятая",
        audioUrl: "https://archive.org/download/librivox/10422/010.mp3",
        durationSeconds: 300,
        pageUrl: mainUrl,
      },
    ],
  });

  const quiet = await seedEntry("quiet", { title: "Тихая" });
  const quietUrl = "https://librivox.org/quiet/";
  await db.insert(links).values({
    entryId: quiet.id,
    sourceId: "librivox",
    url: quietUrl,
    narrator: null,
    position: 0,
    access: "free",
    basis: "public_domain",
  });
  await db.insert(episodes).values({
    entryId: quiet.id,
    key: "librivox:9:001",
    title: "Единственная",
    durationSeconds: 10,
    url: quietUrl,
    audioUrl: "https://archive.org/download/quiet/1.mp3",
    status: "published",
  });
  expect(await librivoxChapters(db, "quiet")).toEqual({
    narrator: null,
    chapters: [
      {
        id: expect.any(Number),
        title: "Единственная",
        audioUrl: "https://archive.org/download/quiet/1.mp3",
        durationSeconds: 10,
        pageUrl: quietUrl,
      },
    ],
  });
});

test("без видимой ссылки LibriVox, глав или опубликованной записи возвращается null", async () => {
  await db.insert(sources).values([
    { id: "akniga", name: "Акнига", host: "akniga.org" },
    { id: "librivox", name: "LibriVox", host: "librivox.org" },
  ]);
  const hidden = await seedEntry("hidden", { title: "Скрытая" });
  const empty = await seedEntry("empty", { title: "Пустая" });
  const review = await seedEntry("review", { title: "На проверке", status: "review" });
  const rejected = await seedEntry("rejected", { title: "Отказ", status: "rejected" });
  const other = await seedEntry("other", { title: "Чужая" });
  await seedEntry("no-links", { title: "Без ссылок" });
  const linkRow = (
    entryId: number,
    sourceId: string,
    url: string,
    hiddenAt: Date | null = null,
  ) => ({
    entryId,
    sourceId,
    url,
    position: 0,
    access: "free" as const,
    basis: sourceId === "librivox" ? ("public_domain" as const) : ("platform_rules" as const),
    ...(hiddenAt === null ? {} : { hiddenAt, hiddenReason: "Жалоба" }),
  });
  await db
    .insert(links)
    .values([
      linkRow(hidden.id, "librivox", "https://librivox.org/hidden/", now),
      linkRow(empty.id, "librivox", "https://librivox.org/empty/"),
      linkRow(review.id, "librivox", "https://librivox.org/review/"),
      linkRow(rejected.id, "librivox", "https://librivox.org/rejected/"),
      linkRow(other.id, "akniga", "https://akniga.org/other"),
    ]);
  const episodeRow = (entryId: number, key: string, url: string) => ({
    entryId,
    key,
    title: "Глава",
    durationSeconds: 60,
    url,
    audioUrl: "https://archive.org/download/x/1.mp3",
    status: "published" as const,
  });
  await db
    .insert(episodes)
    .values([
      episodeRow(hidden.id, "librivox:1:001", "https://librivox.org/hidden/"),
      episodeRow(review.id, "librivox:2:001", "https://librivox.org/review/"),
      episodeRow(rejected.id, "librivox:3:001", "https://librivox.org/rejected/"),
      episodeRow(other.id, "akniga:1:001", "https://akniga.org/other"),
    ]);
  for (const slug of ["hidden", "empty", "review", "rejected", "other", "no-links", "unknown"]) {
    expect(await librivoxChapters(db, slug)).toBeNull();
  }
});
