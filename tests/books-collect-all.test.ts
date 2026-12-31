import { afterEach, beforeEach, expect, test } from "vitest";
import type { BookPage } from "@/books/akniga";
import * as collect from "@/books/collect";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { bookPages, entries, links, sources, topics } from "@/db/schema";

const { SITEMAP_INDEX_URL } = collect;
const now = new Date("2026-02-01T12:00:00Z");
const site = "https://akniga.org";
const mapUrl = (n: number) => `${site}/sitemap_audiobooks_${n}.xml`;
const empty = { checked: 0, added: 0, review: 0, linked: 0, skipped: 0, errors: [] };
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

function page(url: string, title: string, fields: Partial<BookPage> = {}) {
  const {
    authors = ["Иванов Иван"],
    narrators = ["Петров Пётр"],
    durationMinutes = 90,
    genre = "Классика",
    free = true,
  } = fields;
  const person = (name: string) => ({ "@type": "Person", name });
  const book = {
    "@type": "Book",
    name: title,
    url,
    author: authors.map(person),
    genre,
    isAccessibleForFree: free,
    workExample: {
      "@type": "Audiobook",
      name: title,
      url,
      readBy: narrators.map(person),
      duration:
        durationMinutes === null
          ? undefined
          : `PT${Math.floor(durationMinutes / 60)}H${durationMinutes % 60}M`,
    },
  };
  return `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": [book] })}</script>`;
}

function sitePages(...numbers: number[]) {
  const xml = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
  const maps = numbers.map((n) => `<sitemap><loc>${mapUrl(n)}</loc></sitemap>`).join("");
  const responses = new Map<string, string>([
    [SITEMAP_INDEX_URL, `<sitemapindex ${xml}>${maps}</sitemapindex>`],
  ]);
  const calls: string[] = [];
  function sitemap(n: number, urls: string[], dates: (string | null)[] = []) {
    const items = urls.map((url, i) => {
      const date = dates[i] === undefined ? now.toISOString() : dates[i];
      return `<url><loc>${url}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}</url>`;
    });
    responses.set(mapUrl(n), `<urlset ${xml}>${items.join("")}</urlset>`);
  }
  async function fetchPage(url: string) {
    calls.push(url);
    const body = responses.get(url);
    if (body === undefined) throw new Error(`Неизвестный адрес ${url}`);
    return body;
  }
  const options = {
    now,
    maxPages: 50,
    pause: async () => {
      calls.push("pause");
    },
  };
  return { responses, calls, sitemap, fetchPage, options };
}

async function seed(
  slug: string,
  title: string,
  fields: Partial<typeof entries.$inferInsert> = {},
) {
  const [book] = await db
    .insert(entries)
    .values({
      slug,
      title,
      author: "Иванов Иван",
      kind: "audiobook",
      status: "published",
      topicId: "fic",
      activities: ["work"],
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

test("обходит карты с последней к первой и читает страницы карты до следующей карты", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1, 2, 3);
  const a = `${site}/map3-a`;
  const b = `${site}/map3-b`;
  const c = `${site}/map2-a`;
  const d = `${site}/map1-a`;
  sitemap(3, [a, b], ["2026-01-31T12:00:00Z", "2026-01-30T12:00:00Z"]);
  sitemap(2, [c], ["2026-01-29T12:00:00Z"]);
  sitemap(1, [d], ["2026-01-28T12:00:00Z"]);
  responses.set(a, page(a, "Первая"));
  responses.set(b, page(b, "Вторая"));
  responses.set(c, page(c, "Третья"));
  responses.set(d, page(d, "Четвёртая"));
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 4,
    added: 4,
  });
  expect(calls.filter((call) => call !== "pause")).toEqual([
    SITEMAP_INDEX_URL,
    mapUrl(3),
    a,
    b,
    mapUrl(2),
    c,
    mapUrl(1),
    d,
  ]);
});

test("внутри карты первой читается страница с самым новым lastmod, старые даты тоже собираются", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1);
  const old = `${site}/old`;
  const middle = `${site}/middle`;
  const newest = `${site}/newest`;
  sitemap(1, [old, middle, newest], ["2015-01-01", "2026-01-30", "2026-01-31"]);
  responses.set(old, page(old, "Старая"));
  responses.set(middle, page(middle, "Средняя"));
  responses.set(newest, page(newest, "Новая"));
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 3,
    added: 3,
  });
  expect(calls.filter((call) => call !== "pause").slice(2)).toEqual([newest, middle, old]);
});

test("страницы из book_pages и известные ссылки не запрашиваются", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1);
  const book = await seed("old", "Старая книга");
  const linked = `${site}/linked`;
  const hidden = `${site}/hidden`;
  await db
    .insert(links)
    .values([
      link(book.id, linked, 0),
      { ...link(book.id, hidden, 1), hiddenAt: now, hiddenReason: "Жалоба" },
    ]);
  const outcomes = ["added", "review", "linked", "skipped", "blocked"] as const;
  const saved = outcomes.map((outcome, i) => ({
    url: `${site}/saved-${i}`,
    outcome,
    reason: outcome === "skipped" ? "short" : outcome === "blocked" ? "Жалоба" : null,
  }));
  await db.insert(bookPages).values(saved);
  const fresh = `${site}/fresh`;
  sitemap(1, [...saved.map((row) => row.url), linked, hidden, fresh]);
  responses.set(fresh, page(fresh, "Новая"));
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 1,
    added: 1,
  });
  expect(calls.filter((call) => call !== "pause")).toEqual([SITEMAP_INDEX_URL, mapUrl(1), fresh]);
});

test("maxPages считает запрошенные страницы книг и после лимита не делает запросов", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1, 2);
  const a = `${site}/a`;
  const b = `${site}/b`;
  const c = `${site}/c`;
  const d = `${site}/d`;
  sitemap(2, [a, b, c], ["2026-01-31T12:00:00Z", "2026-01-30T12:00:00Z", "2026-01-29T12:00:00Z"]);
  sitemap(1, [d], ["2026-01-28T12:00:00Z"]);
  responses.set(a, page(a, "Первая"));
  responses.set(b, page(b, "Вторая"));
  expect(await collect.collectAllBooks(db, fetchPage, { ...options, maxPages: 2 })).toEqual({
    ...empty,
    checked: 2,
    added: 2,
  });
  expect(calls.filter((call) => call !== "pause")).toEqual([SITEMAP_INDEX_URL, mapUrl(2), a, b]);
});

test("shouldStop завершает запуск перед следующим запросом, собранное сохраняется, второй запуск продолжает", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1, 2);
  const first = `${site}/first`;
  const second = `${site}/second`;
  const third = `${site}/third`;
  sitemap(2, [first, second], ["2026-01-31T12:00:00Z", "2026-01-30T12:00:00Z"]);
  sitemap(1, [third], ["2026-01-29T12:00:00Z"]);
  responses.set(first, page(first, "Первая"));
  responses.set(second, page(second, "Вторая"));
  responses.set(third, page(third, "Третья"));
  const shouldStop = () => calls.filter((call) => call !== "pause").length >= 3;
  expect(await collect.collectAllBooks(db, fetchPage, { ...options, shouldStop })).toEqual({
    ...empty,
    checked: 1,
    added: 1,
  });
  expect(calls.filter((call) => call !== "pause")).toEqual([SITEMAP_INDEX_URL, mapUrl(2), first]);
  expect(await db.select().from(bookPages)).toMatchObject([{ url: first, outcome: "added" }]);
  expect(await db.select().from(entries)).toHaveLength(1);
  calls.length = 0;
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 2,
    added: 2,
  });
  expect(calls.filter((call) => call !== "pause")).toEqual([
    SITEMAP_INDEX_URL,
    mapUrl(2),
    second,
    mapUrl(1),
    third,
  ]);
  expect(await db.select().from(entries)).toHaveLength(3);
  expect(await db.select().from(links)).toHaveLength(3);
  expect(await db.select().from(bookPages)).toHaveLength(3);
});

test("нечитаемая карта даёт одну строку ошибки, остальные карты собираются", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1, 2, 3);
  const fromThree = `${site}/from-three`;
  const fromOne = `${site}/from-one`;
  sitemap(3, [fromThree], ["2026-01-31T12:00:00Z"]);
  sitemap(1, [fromOne], ["2026-01-29T12:00:00Z"]);
  responses.set(fromThree, page(fromThree, "Третья"));
  responses.set(fromOne, page(fromOne, "Первая"));
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 2,
    added: 2,
    errors: [expect.stringMatching(/\S/)],
  });
  expect(calls.filter((call) => call !== "pause")).toEqual([
    SITEMAP_INDEX_URL,
    mapUrl(3),
    fromThree,
    mapUrl(2),
    mapUrl(1),
    fromOne,
  ]);
});

test("ошибка страницы даёт строку ошибки, не пишется в book_pages и страница читается снова", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1);
  const missing = `${site}/missing`;
  const good = `${site}/good`;
  sitemap(1, [missing, good], [now.toISOString(), "2026-01-31T12:00:00Z"]);
  responses.set(good, page(good, "Хорошая"));
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 1,
    added: 1,
    errors: [expect.stringMatching(/\S/)],
  });
  expect(await db.select().from(bookPages)).toMatchObject([{ url: good, outcome: "added" }]);
  calls.length = 0;
  responses.set(missing, page(missing, "Пропущенная"));
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 1,
    added: 1,
  });
  expect(calls.filter((call) => call !== "pause")).toEqual([SITEMAP_INDEX_URL, mapUrl(1), missing]);
  expect(await db.select().from(bookPages).orderBy(bookPages.url)).toMatchObject([
    { url: good, outcome: "added" },
    { url: missing, outcome: "added" },
  ]);
});

test("пять ошибок подряд завершают запуск, успех между ошибками сбрасывает счёт", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1, 2);
  const urls = Array.from({ length: 10 }, (_, i) => `${site}/page-${i + 1}`);
  const dates = urls.map((_, i) => new Date(now.getTime() - i * 60_000).toISOString());
  sitemap(2, urls, dates);
  sitemap(1, []);
  const requests = () => calls.filter((call) => call !== "pause");
  const firstRun = await collect.collectAllBooks(db, fetchPage, options);
  expect(firstRun.checked).toBe(0);
  expect(firstRun.added).toBe(0);
  expect(firstRun.errors).toHaveLength(5);
  for (const line of firstRun.errors) expect(line).toMatch(/\S/);
  expect(requests()).toEqual([SITEMAP_INDEX_URL, mapUrl(2), ...urls.slice(0, 5)]);
  expect(await db.select().from(bookPages)).toEqual([]);
  const fifth = urls[4];
  const tenth = urls[9];
  if (!fifth || !tenth) throw new Error("Нет страниц");
  responses.set(fifth, page(fifth, "Пятая"));
  responses.set(tenth, page(tenth, "Десятая"));
  calls.length = 0;
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 2,
    added: 2,
    errors: Array.from({ length: 8 }, () => expect.stringMatching(/\S/)),
  });
  expect(requests()).toEqual([SITEMAP_INDEX_URL, mapUrl(2), ...urls, mapUrl(1)]);
  expect(await db.select().from(bookPages)).toHaveLength(2);
});

test("удалённые страницы не останавливают запуск, сколько бы их ни было подряд", async () => {
  const { responses, sitemap, fetchPage, options } = sitePages(1);
  const gone = Array.from({ length: 7 }, (_, i) => `${site}/gone-${i}`);
  const good = `${site}/good`;
  sitemap(1, [...gone, good], [...gone.map(() => now.toISOString()), "2026-01-01T12:00:00Z"]);
  responses.set(good, page(good, "Хорошая"));
  const fetchOrGone = async (url: string) => {
    const at = gone.indexOf(url);
    if (at >= 0) throw new Error(`Сервер ответил статусом ${at % 2 === 0 ? 404 : 410}`);
    return fetchPage(url);
  };
  const report = await collect.collectAllBooks(db, fetchOrGone, options);
  expect(report).toMatchObject({ checked: 1, added: 1 });
  expect(report.errors).toHaveLength(7);
});

test("новые книги сохраняются по правилам collectBooks: публикация, пропуск с причиной, ссылка на книгу каталога", async () => {
  const { responses, sitemap, fetchPage, options } = sitePages(1);
  const existing = await seed("zvonar", "Звонарь");
  const publishUrl = `${site}/a-new`;
  const skipUrl = `${site}/b-paid`;
  const linkUrl = `${site}/c-linked`;
  sitemap(
    1,
    [publishUrl, skipUrl, linkUrl],
    ["2026-01-31T12:00:00Z", "2026-01-30T12:00:00Z", "2026-01-29T12:00:00Z"],
  );
  responses.set(publishUrl, page(publishUrl, "Новая книга"));
  responses.set(skipUrl, page(skipUrl, "Платная книга", { free: false }));
  responses.set(linkUrl, page(linkUrl, "Звонарь"));
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 3,
    added: 1,
    linked: 1,
    skipped: 1,
  });
  const books = await db.select().from(entries).orderBy(entries.id);
  expect(books).toMatchObject([
    { id: existing.id, title: "Звонарь", status: "published" },
    {
      title: "Новая книга",
      author: "Иван Иванов",
      kind: "audiobook",
      status: "published",
      topicId: "classic",
      sitting: "hour",
    },
  ]);
  const added = books.find((book) => book.title === "Новая книга");
  if (!added) throw new Error("Нет новой книги");
  expect(await db.select().from(bookPages).orderBy(bookPages.url)).toMatchObject([
    { url: publishUrl, outcome: "added", entryId: added.id, reason: null },
    { url: skipUrl, outcome: "skipped", entryId: null, reason: "paid" },
    { url: linkUrl, outcome: "linked", entryId: existing.id, reason: null },
  ]);
  expect(await db.select().from(links).orderBy(links.url)).toMatchObject([
    { ...link(added.id, publishUrl, 0), narrator: "Петров Пётр", durationMinutes: 90 },
    { ...link(existing.id, linkUrl, 0), narrator: "Петров Пётр", durationMinutes: 90 },
  ]);
});

const broken = "<html><body>Страница без описания книги</body></html>";

test("страницы, которые не разобрать, не останавливают сбор и после удачной страницы не запрашиваются снова", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1);
  const bad = Array.from({ length: 6 }, (_, i) => `${site}/bad-${i}`);
  const good = `${site}/good`;
  const urls = [...bad, good];
  const dates = urls.map((_, i) => new Date(now.getTime() - i * 60_000).toISOString());
  sitemap(1, urls, dates);
  for (const url of bad) responses.set(url, broken);
  responses.set(good, page(good, "Хорошая"));
  const report = await collect.collectAllBooks(db, fetchPage, options);
  expect(report).toMatchObject({ checked: 1, added: 1 });
  expect(report.errors).toHaveLength(6);
  expect(await db.select().from(bookPages).orderBy(bookPages.url)).toMatchObject([
    ...bad.map((url) => ({ url, outcome: "skipped", reason: "unreadable" })),
    { url: good, outcome: "added" },
  ]);
  calls.length = 0;
  expect(await collect.collectAllBooks(db, fetchPage, options)).toEqual(empty);
  expect(calls.filter((call) => call !== "pause")).toEqual([SITEMAP_INDEX_URL, mapUrl(1)]);
});

test("если не разобрать ни одной страницы, сбор останавливается на тридцатой и ничего не запоминает", async () => {
  const { responses, sitemap, fetchPage, options } = sitePages(1);
  const urls = Array.from({ length: 40 }, (_, i) => `${site}/bad-${i}`);
  sitemap(1, urls);
  for (const url of urls) responses.set(url, broken);
  const report = await collect.collectAllBooks(db, fetchPage, { ...options, maxPages: 100 });
  expect(report.errors).toHaveLength(30);
  expect(await db.select().from(bookPages)).toEqual([]);
});
