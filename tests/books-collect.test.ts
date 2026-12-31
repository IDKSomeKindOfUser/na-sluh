import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { BookPage } from "@/books/akniga";
import { collectBooks, findRecordings, SITEMAP_INDEX_URL } from "@/books/collect";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { bookPages, entries, links, sources, topics } from "@/db/schema";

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

test("две карты с наибольшими номерами, общая сортировка, граница недели, лимит и паузы", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(10, 2, 9);
  const latest = `${site}/latest`;
  const edge = `${site}/edge`;
  const older = `${site}/older`;
  const undated = `${site}/undated`;
  const known = `${site}/known`;
  const hidden = `${site}/hidden`;
  const saved = `${site}/saved`;
  const extra = `${site}/extra`;
  const book = await seed("old", "Старая книга");
  await db
    .insert(links)
    .values([
      link(book.id, known, 0),
      { ...link(book.id, hidden, 1), hiddenAt: now, hiddenReason: "Жалоба" },
    ]);
  await db.insert(bookPages).values({ url: saved, outcome: "skipped", reason: "short" });
  sitemap(10, [edge, older, known, saved], ["2026-01-25T12:00:00Z", "2026-01-25T11:59:59Z"]);
  sitemap(
    9,
    [undated, hidden, latest, extra],
    [null, now.toISOString(), "2026-01-31T12:00:00Z", "2026-01-25T12:00:01Z"],
  );
  responses.set(latest, page(latest, "Новая"));
  responses.set(extra, page(extra, "Ещё одна"));
  responses.set(edge, page(edge, "На границе"));

  expect(await collectBooks(db, fetchPage, { ...options, maxPages: 2 })).toEqual({
    ...empty,
    checked: 2,
    added: 2,
  });
  const requests = calls.filter((call) => call !== "pause");
  expect(requests[0]).toBe(SITEMAP_INDEX_URL);
  expect(requests.slice(1, 3).sort()).toEqual([mapUrl(10), mapUrl(9)].sort());
  expect(requests.slice(3)).toEqual([latest, extra]);
  for (const request of requests.slice(1)) expect(calls[calls.indexOf(request) - 1]).toBe("pause");
  calls.length = 0;
  expect(await collectBooks(db, fetchPage, options)).toEqual({ ...empty, checked: 1, added: 1 });
  expect(calls.filter((call) => call.startsWith(site) && !call.endsWith(".xml"))).toEqual([edge]);
});

test("ошибка индекса останавливает сбор, ошибка одной карты оставляет вторую", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1, 2);
  const index = responses.get(SITEMAP_INDEX_URL);
  if (!index) throw new Error("Нет индекса");
  responses.delete(SITEMAP_INDEX_URL);
  const errors = [expect.stringMatching(/\S/)];
  expect(await collectBooks(db, fetchPage, options)).toEqual({ ...empty, errors });
  expect(calls).toEqual([SITEMAP_INDEX_URL]);
  expect(await db.select().from(bookPages)).toEqual([]);
  responses.set(SITEMAP_INDEX_URL, index);
  const url = `${site}/good`;
  sitemap(1, [url]);
  responses.set(url, page(url, "Книга"));
  expect(await collectBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 1,
    added: 1,
    errors,
  });
  expect(calls).toContain(mapUrl(2));
});

test("ошибки загрузки и разбора не сохраняются, обе страницы читаются повторно", async () => {
  const { responses, sitemap, fetchPage, options } = sitePages(1);
  const missing = `${site}/missing`;
  const broken = `${site}/broken`;
  const good = `${site}/good`;
  sitemap(1, [missing, broken, good], [now.toISOString(), "2026-01-31", "2026-01-30"]);
  responses.set(broken, "<html>Ошибка</html>");
  responses.set(good, page(good, "Книга"));
  expect(await collectBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 1,
    added: 1,
    errors: [expect.stringMatching(/\S/), expect.stringMatching(/\S/)],
  });
  expect(await db.select().from(bookPages)).toMatchObject([{ url: good, outcome: "added" }]);
  responses.set(missing, page(missing, "Первая"));
  responses.set(broken, page(broken, "Вторая"));
  expect(await collectBooks(db, fetchPage, options)).toEqual({ ...empty, checked: 2, added: 2 });
});

test("жанры, границы длительности, отрывки и порядок причин пропуска", async () => {
  const { responses, sitemap, fetchPage, options } = sitePages(1);
  const genres = [
    ["Фантастика, фэнтези", "fantasy"],
    ["Детективы, триллеры", "detective"],
    ["Роман, проза", "fic"],
    ["Ужасы, мистика", "fic"],
    ["Классика", "classic"],
    ["Психология, философия", "psychology"],
    ["Аудиоспектакли", "fic"],
    ["Приключения", "fic"],
    ["История", "hist"],
    ["Научно-популярное", "sci"],
    ["Юмор, сатира", "fic"],
    ["Бизнес", "biz"],
    ["Аудиосказки и рассказы для детей", "kids"],
    ["Сказки", "fic"],
    ["Биографии, мемуары", "hist"],
    ["Медицина, здоровье", "health"],
    ["Путешествия", "travel"],
  ] as const;
  const skipped: (readonly [Partial<BookPage>, string])[] = [
    [{ free: false, narrators: [], durationMinutes: 1, genre: null }, "paid"],
    [{ narrators: [], durationMinutes: 1, genre: null }, "no_narrator"],
    [{ durationMinutes: 59, genre: null }, "short"],
    [{ durationMinutes: null }, "short"],
    ...[
      "Ранобэ, новеллы",
      "Эзотерика",
      "Разное",
      "Религия",
      "Поэзия",
      "Обучение",
      "На иностранных языках",
      "Другой",
      null,
    ].map((genre) => [{ genre }, "genre"] as const),
  ];
  const urls: string[] = [];
  function add(title: string, fields: Partial<BookPage>) {
    const url = `${site}/book-${urls.length}`;
    urls.push(url);
    responses.set(url, page(url, title, fields));
    return url;
  }
  const expected = genres.map(([genre, topicId], i) => {
    const title =
      `Книга ${i} ${["ФРАГМЕНТ", "ОтРыВоК", "ознакомительный", "Фрагменты"][i] ?? ""}`.trim();
    const durationMinutes = [60, 120, 121][i % 3] ?? 60;
    const url = add(title, { genre, durationMinutes });
    return {
      url,
      title,
      topicId,
      kind: genre === "Аудиоспектакли" ? "audio_drama" : "audiobook",
      sitting: durationMinutes <= 120 ? "hour" : "parts",
      status: i < 3 ? "review" : "published",
      outcome: i < 3 ? "review" : "added",
      reason: i < 3 ? "fragment" : null,
    };
  });
  const rejected = skipped.map(([fields, reason], i) => ({
    url: add(`Отрывок ${i}`, fields),
    reason,
    outcome: "skipped",
    entryId: null,
  }));
  sitemap(1, urls);
  expect(await collectBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: urls.length,
    added: genres.length - 3,
    review: 3,
    skipped: skipped.length,
  });
  const books = await db.select().from(entries);
  const decisions = await db.select().from(bookPages);
  expect(books).toHaveLength(genres.length);
  expect(await db.select().from(links)).toHaveLength(genres.length);
  expect(decisions).toHaveLength(urls.length);
  expect(decisions).toEqual(
    expect.arrayContaining(rejected.map((row) => expect.objectContaining(row))),
  );
  for (const { url, outcome, reason, ...book } of expected) {
    const saved = books.find((row) => row.title === book.title);
    expect(saved).toMatchObject(book);
    expect(decisions.find((row) => row.url === url)).toMatchObject({
      outcome,
      reason,
      entryId: saved?.id,
    });
  }
});

test("две записи одной книги за один запуск и совпадение названия у другого автора", async () => {
  const { responses, sitemap, fetchPage, options } = sitePages(1);
  const first = `${site}/first`;
  const second = `${site}/second`;
  const other = `${site}/other`;
  await seed("ezh-petrov-petr", "Подкаст", { kind: "podcast" });
  await seed("ezh-petrov-petr-2", "Канал", { kind: "youtube" });
  const authors = ["Иванов Иван", "Сидоров Семён"];
  sitemap(1, [other, second, first], ["2026-01-30", "2026-01-31", now.toISOString()]);
  responses.set(first, page(first, "«Ёж»", { authors, narrators: ["А", "Б"] }));
  responses.set(
    second,
    page(second, "ЕЖ!", { authors: ["Семен Сидоров", "Иван Иванов"], durationMinutes: 120 }),
  );
  responses.set(other, page(other, "еж", { authors: ["Петров Пётр"] }));
  expect(await collectBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 3,
    added: 1,
    linked: 1,
    review: 1,
  });
  const books = await db
    .select()
    .from(entries)
    .where(eq(entries.kind, "audiobook"))
    .orderBy(entries.id);
  expect(books).toMatchObject([
    {
      slug: "ezh",
      title: "«Ёж»",
      author: "Иван Иванов, Семён Сидоров",
      status: "published",
      activities: [],
      addedOn: "2026-02-01",
    },
    {
      slug: "ezh-petrov-petr-3",
      title: "еж",
      author: "Пётр Петров",
      status: "review",
      activities: [],
      addedOn: "2026-02-01",
    },
  ]);
  const [a, b] = books;
  if (!a || !b) throw new Error("Нет книг");
  expect(await db.select().from(links).orderBy(links.id)).toMatchObject([
    { ...link(a.id, first, 0), narrator: "А, Б", durationMinutes: 90 },
    { ...link(a.id, second, 1), narrator: "Петров Пётр", durationMinutes: 120 },
    { ...link(b.id, other, 0), narrator: "Петров Пётр", durationMinutes: 90 },
  ]);
  expect(await db.select().from(bookPages).orderBy(bookPages.url)).toMatchObject([
    { url: first, outcome: "added", entryId: a.id, reason: null },
    { url: other, outcome: "review", entryId: b.id, reason: "same_title" },
    { url: second, outcome: "linked", entryId: a.id, reason: null },
  ]);
});

test("совпадения по авторам, отклонённая книга и половина видимой длительности", async () => {
  const { responses, sitemap, fetchPage, options } = sitePages(1);
  const drama = await seed("drama", "«Сцена»", {
    kind: "audio_drama",
    status: "review",
    author: "Иванов Иван, Петров Пётр и Сидоров Семён",
  });
  const book = await seed("book", "Книга");
  await seed("no", "Отказ", { status: "rejected" });
  await seed("show", "Шоу", { kind: "podcast" });
  await seed("video", "Канал", { kind: "youtube" });
  const originals = await db
    .insert(links)
    .values([
      { ...link(drama.id, `${site}/old`, 4), durationMinutes: 100 },
      {
        ...link(drama.id, `${site}/hidden`, 9),
        durationMinutes: 500,
        hiddenAt: now,
        hiddenReason: "Жалоба",
      },
      link(book.id, `${site}/unknown`, 2),
    ])
    .returning();
  const before = await db.select().from(entries).orderBy(entries.id);
  const authors = ["Семен Сидоров", "Иван Иванов", "Петр Петров"];
  const half = `${site}/half`;
  const fragment = `${site}/fragment`;
  const paid = `${site}/paid`;
  const refused = `${site}/refused`;
  const show = `${site}/show`;
  const video = `${site}/video`;
  sitemap(1, [half, fragment, paid, refused, show, video]);
  responses.set(
    half,
    page(half, "СЦЕНА", { authors, durationMinutes: 50, genre: null, narrators: [], free: false }),
  );
  responses.set(fragment, page(fragment, "Сцена", { authors, durationMinutes: 49 }));
  responses.set(paid, page(paid, "Книга", { durationMinutes: null, free: false }));
  responses.set(refused, page(refused, "Отказ"));
  responses.set(show, page(show, "Шоу", { genre: null }));
  responses.set(video, page(video, "Канал", { genre: null }));
  expect(await collectBooks(db, fetchPage, options)).toEqual({
    ...empty,
    checked: 6,
    linked: 2,
    skipped: 4,
  });
  expect(await db.select().from(entries).orderBy(entries.id)).toEqual(before);
  const saved = await db.select().from(links).orderBy(links.id);
  expect(saved.slice(0, 3)).toEqual(originals);
  expect(saved.slice(3).sort((a, b) => a.url.localeCompare(b.url))).toMatchObject([
    { ...link(drama.id, half, 10), narrator: null, durationMinutes: 50, access: "paid" },
    { ...link(book.id, paid, 3), narrator: "Петров Пётр", durationMinutes: null, access: "paid" },
  ]);
  expect(await db.select().from(bookPages).orderBy(bookPages.url)).toMatchObject([
    { url: fragment, outcome: "skipped", reason: "fragment" },
    { url: half, outcome: "linked", entryId: drama.id },
    { url: paid, outcome: "linked", entryId: book.id },
    { url: refused, outcome: "skipped", reason: "rejected" },
    { url: show, outcome: "skipped", reason: "genre" },
    { url: video, outcome: "skipped", reason: "genre" },
  ]);
});

test("сбой записи решения откатывает книгу и ссылку, следующая страница сохраняется", async () => {
  const { responses, sitemap, fetchPage, options } = sitePages(1);
  const bad = `${site}/bad`;
  const good = `${site}/good`;
  await db.execute(
    sql`alter table book_pages add constraint fail_bad check (url <> 'https://akniga.org/bad')`,
  );
  sitemap(1, [bad, good], [now.toISOString(), "2026-01-31"]);
  responses.set(bad, page(bad, "Секретное название"));
  responses.set(good, page(good, "Книга"));
  const report = await collectBooks(db, fetchPage, options);
  expect(report).toEqual({ ...empty, checked: 1, added: 1, errors: [expect.stringMatching(/\S/)] });
  expect(report.errors.join("")).not.toMatch(
    /\b(insert|select|update|delete)\b|Секретное название|<script|[\r\n]/i,
  );
  expect(await db.select().from(entries)).toMatchObject([{ title: "Книга" }]);
  expect(await db.select().from(links)).toMatchObject([{ url: good }]);
  expect(await db.select().from(bookPages)).toMatchObject([{ url: good, outcome: "added" }]);
});

test("поиск читает все карты без ограничения по дате, перепроверяет пропуски и не создаёт книги", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1, 2, 10);
  const book = await seed("book", "Звонарь");
  const drama = await seed("drama", "Сцена", { kind: "audio_drama", status: "review" });
  await seed("rejected", "Отказ", { status: "rejected" });
  await seed("show", "Шоу", { kind: "podcast" });
  const url = (slug: string) => `${site}/ivanov-ivan-${slug}`;
  const old = url("zvonar");
  const wrong = url("zvonar-2");
  const blocked = url("zvonar-3");
  const known = url("zvonar-4");
  const fresh = url("scena");
  await db.insert(links).values({ ...link(book.id, known, 5), durationMinutes: 80 });
  await db.insert(bookPages).values([
    { url: old, outcome: "skipped", reason: "short" },
    { url: blocked, outcome: "blocked", reason: "Жалоба" },
  ]);
  sitemap(1, [old, blocked, known], ["2015-01-01"]);
  sitemap(2, [wrong, url("otkaz"), url("shou"), url("drugaya")]);
  sitemap(10, [fresh], [null]);
  responses.set(old, page(old, "Звонарь", { durationMinutes: 40, free: false }));
  responses.set(wrong, page(wrong, "Звонарь", { authors: ["Другой Автор"] }));
  responses.set(fresh, page(fresh, "Сцена"));
  expect(await findRecordings(db, fetchPage, options)).toEqual({ ...empty, checked: 2, linked: 2 });
  expect(calls.filter((call) => call !== "pause").sort()).toEqual(
    [SITEMAP_INDEX_URL, mapUrl(1), mapUrl(2), mapUrl(10), old, wrong, fresh].sort(),
  );
  expect(await db.select().from(entries)).toHaveLength(4);
  expect(await db.select().from(links).orderBy(links.url)).toMatchObject([
    link(drama.id, fresh, 0),
    { ...link(book.id, old, 6), durationMinutes: 40, access: "paid" },
    link(book.id, known, 5),
  ]);
  expect(await db.select().from(bookPages).orderBy(bookPages.url)).toMatchObject([
    { url: fresh, outcome: "linked", entryId: drama.id },
    { url: old, outcome: "linked", entryId: book.id, reason: null },
    { url: blocked, outcome: "blocked" },
  ]);
});

test("лимит поиска считается по прочитанным страницам, короткий отрывок не добавляется", async () => {
  const { responses, calls, sitemap, fetchPage, options } = sitePages(1);
  const book = await seed("book", "Звонарь");
  const urls = [1, 2, 3].map((n) => `${site}/ivanov-ivan-zvonar-${n}`);
  await db.insert(links).values({ ...link(book.id, `${site}/old`, 0), durationMinutes: 200 });
  sitemap(1, urls);
  for (const url of urls) responses.set(url, page(url, "Звонарь", { durationMinutes: 99 }));
  expect(await findRecordings(db, fetchPage, { ...options, maxPages: 1 })).toEqual({
    ...empty,
    checked: 1,
    skipped: 1,
  });
  const read = calls.filter((call) => urls.includes(call));
  expect(read).toHaveLength(1);
  expect(await db.select().from(bookPages)).toMatchObject([
    { url: read[0], outcome: "skipped", reason: "fragment" },
  ]);
  expect(await db.select().from(links)).toHaveLength(1);
});

test("книга без автора запоминается пропущенной, платная без пометки читается как платная", async () => {
  const { responses, sitemap, fetchPage, options } = sitePages(1);
  const anonymous = `${site}/anonymous`;
  const paid = `${site}/paid`;
  const script = (fields: object) =>
    `<script type="application/ld+json">${JSON.stringify({ "@type": "Book", ...fields })}</script>`;
  sitemap(1, [anonymous, paid], [now.toISOString(), "2026-01-31"]);
  responses.set(anonymous, script({ name: "Саги", isAccessibleForFree: true }));
  responses.set(
    paid,
    `${script({ name: "Отрывок", author: { name: "Автор" } })}<a class="shop--button shop--button-buy">Слушать полностью</a>`,
  );
  expect(await collectBooks(db, fetchPage, options)).toEqual({ ...empty, checked: 2, skipped: 2 });
  expect(await db.select().from(bookPages).orderBy(bookPages.url)).toMatchObject([
    { url: anonymous, outcome: "skipped", reason: "no_author" },
    { url: paid, outcome: "skipped", reason: "paid" },
  ]);
  expect(await collectBooks(db, fetchPage, options)).toEqual(empty);
});
