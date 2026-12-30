import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, test } from "vitest";
import { collectBooks, findRecordings, SITEMAP_INDEX_URL } from "@/books/collect";
import { bookQueue, removedLinks, removeLink, setBookStatus } from "@/books/moderate";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { bookPages, entries, links, sources, topics } from "@/db/schema";

const now = new Date("2026-02-01T12:00:00Z");
const later = new Date("2026-02-02T12:00:00Z");
const site = "https://akniga.org";
const known = `${site}/ivanov-ivan-zvonar`;
const unknown = `${known}-2`;
let db: Database;

beforeEach(async () => {
  db = await openDatabase();
  const ids = [
    "fantasy",
    "detective",
    "fic",
    "classic",
    "psychology",
    "hist",
    "sci",
    "biz",
    "kids",
    "health",
    "travel",
  ];
  await db.insert(topics).values(ids.map((id, position) => ({ id, name: id, position })));
  await db.insert(sources).values({ id: "akniga", name: "Акнига", host: "akniga.org" });
}, 30000);

afterEach(async () => {
  await closeDatabase(db);
});

async function seed(slug: string, fields: Partial<typeof entries.$inferInsert> = {}) {
  const [book] = await db
    .insert(entries)
    .values({
      slug,
      title: "Звонарь",
      author: "Иванов Иван",
      kind: "audiobook",
      status: "review",
      topicId: "fic",
      activities: [],
      ...fields,
    })
    .returning();
  if (!book) throw new Error("Нет записи");
  return book;
}

function link(entryId: number, url: string, position: number) {
  return {
    entryId,
    url,
    position,
    sourceId: "akniga",
    access: "free",
    basis: "platform_rules",
  } as const;
}

test("очередь книг с видимыми ссылками по убыванию id, первая ссылка по позиции", async () => {
  const book = await seed("book");
  const drama = await seed("drama", { kind: "audio_drama", title: "Сцена", author: "Петров Пётр" });
  const hidden = await seed("hidden");
  await seed("no-links");
  const published = await seed("published", { status: "published" });
  const rejected = await seed("rejected", { status: "rejected" });
  const show = await seed("show", { kind: "podcast" });
  const video = await seed("video", { kind: "youtube" });
  const removed = { hiddenAt: now, hiddenReason: "Жалоба" };
  await db
    .insert(links)
    .values([
      link(book.id, known, 8),
      { ...link(book.id, `${site}/hidden-first`, 0), ...removed },
      link(book.id, unknown, 3),
      link(drama.id, `${site}/drama`, 0),
      { ...link(hidden.id, `${site}/hidden`, 0), ...removed },
      link(published.id, `${site}/published`, 0),
      link(rejected.id, `${site}/rejected`, 0),
      link(show.id, `${site}/show`, 0),
      link(video.id, `${site}/video`, 0),
    ]);
  await db
    .insert(bookPages)
    .values({ url: unknown, outcome: "review", entryId: book.id, reason: "same_title" });
  expect(await bookQueue(db)).toEqual([
    { id: drama.id, title: drama.title, author: drama.author, reason: null, url: `${site}/drama` },
    { id: book.id, title: book.title, author: book.author, reason: "same_title", url: unknown },
  ]);
});

test("номер выбирает id, строка выбирает slug, чужие записи и неверные номера пропускаются", async () => {
  const book = await seed("book");
  const drama = await seed(String(book.id), { kind: "audio_drama" });
  const show = await seed("show", { kind: "podcast" });
  const video = await seed("video", { kind: "youtube" });
  expect(await setBookStatus(db, book.id, "published")).toBe(true);
  expect(await setBookStatus(db, String(book.id), "rejected")).toBe(true);
  for (const key of [show.id, video.slug, "missing", 999, -1, Number.MAX_SAFE_INTEGER]) {
    expect(await setBookStatus(db, key, "published")).toBe(false);
  }
  expect(await db.select().from(entries).orderBy(entries.id)).toEqual([
    { ...book, status: "published" },
    { ...drama, status: "rejected" },
    show,
    video,
  ]);
});

test("пустая причина и адрес без HTTPS отклоняются без записи", async () => {
  for (const [url, reason] of [
    [known, ""],
    [known, "  "],
    ["http://akniga.org/book", "Жалоба"],
    ["book", "Жалоба"],
  ] as const) {
    await expect(async () => removeLink(db, url, reason, now)).rejects.toThrow();
  }
  expect(await db.select().from(bookPages)).toEqual([]);
  expect(await db.select().from(links)).toEqual([]);
  expect(await removeLink(db, known, "Жалоба", now)).toBe("blocked");
});

test("скрытие и блокировка нормализуют адрес, повтор не дублирует запись, список начинается с новых", async () => {
  const book = await seed("book");
  const original = link(book.id, known, 0);
  await db.insert(links).values(original);
  await db
    .insert(bookPages)
    .values({ url: known, outcome: "review", reason: "fragment", entryId: book.id });
  for (let i = 0; i < 2; i++) {
    expect(await removeLink(db, `  ${known}?ref=1#player  `, "Жалоба", now)).toBe("hidden");
    expect(await removeLink(db, ` ${unknown}#player `, "Запрет", later)).toBe("blocked");
  }
  expect(await db.select().from(links)).toMatchObject([
    { ...original, hiddenAt: now, hiddenReason: "Жалоба" },
  ]);
  expect(await db.select().from(bookPages).orderBy(bookPages.url)).toMatchObject([
    { url: known, outcome: "blocked", reason: "Жалоба" },
    { url: unknown, outcome: "blocked", reason: "Запрет", entryId: null },
  ]);
  expect(await bookQueue(db)).toEqual([]);
  expect(await removedLinks(db)).toEqual([
    { url: unknown, reason: "Запрет", removedAt: later },
    { url: known, reason: "Жалоба", removedAt: now },
  ]);
});

test("список включает ранее скрытые ссылки без решения и только блокировки среди неизвестных адресов", async () => {
  const book = await seed("book");
  await db
    .insert(links)
    .values([
      { ...link(book.id, known, 0), hiddenAt: later, hiddenReason: "Скрыта" },
      link(book.id, unknown, 1),
    ]);
  await db.insert(bookPages).values([
    { url: `${site}/blocked`, outcome: "blocked", reason: "Запрет", checkedAt: now },
    { url: `${site}/skipped`, outcome: "skipped", reason: "short", checkedAt: later },
  ]);
  expect(await removedLinks(db)).toEqual([
    { url: known, reason: "Скрыта", removedAt: later },
    { url: `${site}/blocked`, reason: "Запрет", removedAt: now },
  ]);
});

test("оба сборщика обходят скрытый и заранее заблокированный адрес, но добавляют другую запись книги", async () => {
  const book = await seed("book", { status: "published" });
  await db.insert(links).values(link(book.id, known, 0));
  await removeLink(db, known, "Жалоба", now);
  await removeLink(db, unknown, "Запрет", now);
  const fresh = `${known}-3`;
  const mapUrl = `${site}/sitemap_audiobooks_1.xml`;
  const xml = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
  const responses = new Map<string, string>([
    [
      SITEMAP_INDEX_URL,
      `<sitemapindex ${xml}><sitemap><loc>${mapUrl}</loc></sitemap></sitemapindex>`,
    ],
    [
      mapUrl,
      `<urlset ${xml}>${[known, unknown, fresh].map((url) => `<url><loc>${url}</loc><lastmod>${later.toISOString()}</lastmod></url>`).join("")}</urlset>`,
    ],
  ]);
  for (const url of [known, unknown, fresh]) {
    const data = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Book",
          url,
          name: book.title,
          author: { "@type": "Person", name: book.author },
          genre: "Классика",
          isAccessibleForFree: true,
          workExample: {
            "@type": "Audiobook",
            url,
            name: book.title,
            duration: "PT2H",
            readBy: [{ "@type": "Person", name: "Петров Пётр" }],
          },
        },
      ],
    };
    responses.set(url, `<script type="application/ld+json">${JSON.stringify(data)}</script>`);
  }
  const calls: string[] = [];
  async function fetchPage(url: string) {
    calls.push(url);
    const body = responses.get(url);
    if (body === undefined) throw new Error(`Неизвестный адрес ${url}`);
    return body;
  }
  const options = { now: later, maxPages: 10, pause: async () => {} };
  const blocked = await db.select().from(bookPages).orderBy(bookPages.url);
  for (const collect of [collectBooks, findRecordings]) {
    calls.length = 0;
    expect(await collect(db, fetchPage, options)).toEqual({
      checked: 1,
      added: 0,
      review: 0,
      linked: 1,
      skipped: 0,
      errors: [],
    });
    expect(calls).toEqual([SITEMAP_INDEX_URL, mapUrl, fresh]);
    expect(await db.select().from(entries)).toEqual([book]);
    expect(await db.select().from(links).orderBy(links.position)).toMatchObject([
      { url: known, hiddenAt: now, hiddenReason: "Жалоба" },
      { url: fresh, entryId: book.id, hiddenAt: null },
    ]);
    expect(await db.select().from(bookPages).orderBy(bookPages.url)).toMatchObject([
      ...blocked,
      { url: fresh, outcome: "linked", entryId: book.id },
    ]);
    await db.delete(links).where(eq(links.url, fresh));
    await db.delete(bookPages).where(eq(bookPages.url, fresh));
  }
});

test("ссылка с параметрами снимается по точному адресу", async () => {
  const book = await seed("book");
  const video = "https://www.youtube.com/watch?v=abc123";
  await db.insert(links).values(link(book.id, video, 0));
  expect(await removeLink(db, ` ${video} `, "Жалоба", now)).toBe("hidden");
  expect(await db.select().from(links)).toMatchObject([{ url: video, hiddenAt: now }]);
});
