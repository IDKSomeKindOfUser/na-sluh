import { eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type TransferManifest, transferBooks, undoTransfer } from "@/books/transfer";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { bookPages, entries, links, sources, topics } from "@/db/schema";

const AKNIGA = "https://akniga.org";
const now = new Date("2026-02-01T12:00:00Z");
const later = new Date("2026-02-02T12:00:00Z");

type NewEntry = typeof entries.$inferInsert;
type NewLink = typeof links.$inferInsert;
type NewPage = typeof bookPages.$inferInsert;

let source: Database;
let target: Database;

beforeEach(async () => {
  source = await openDatabase();
  target = await openDatabase();
  for (const db of [source, target]) {
    await db.insert(topics).values([
      { id: "fic", name: "Проза", position: 0 },
      { id: "classic", name: "Классика", position: 1 },
      { id: "fantasy", name: "Фантастика", position: 2 },
    ]);
    await db.insert(sources).values([
      { id: "akniga", name: "Акнига", host: "akniga.org" },
      { id: "librivox", name: "LibriVox", host: "librivox.org" },
    ]);
  }
}, 30000);

afterEach(async () => {
  await Promise.all([closeDatabase(source), closeDatabase(target)]);
});

async function addBook(db: Database, fields: Partial<NewEntry> & { slug: string }) {
  const [row] = await db
    .insert(entries)
    .values({
      title: "Звонарь",
      author: "Иванов Иван",
      kind: "audiobook",
      status: "published",
      topicId: "fic",
      activities: [],
      ...fields,
    })
    .returning();
  if (!row) throw new Error("Нет записи");
  return row;
}

function linkRow(entryId: number, url: string, fields: Partial<NewLink> = {}): NewLink {
  return {
    entryId,
    sourceId: "akniga",
    url,
    position: 0,
    access: "free",
    basis: "platform_rules",
    ...fields,
  };
}

async function addLink(db: Database, entryId: number, url: string, fields: Partial<NewLink> = {}) {
  const [row] = await db
    .insert(links)
    .values(linkRow(entryId, url, fields))
    .returning();
  if (!row) throw new Error("Нет ссылки");
  return row;
}

function pageRow(url: string, fields: Partial<NewPage> = {}): NewPage {
  return { url, outcome: "skipped", ...fields };
}

async function addPage(db: Database, url: string, fields: Partial<NewPage> = {}) {
  const [row] = await db.insert(bookPages).values(pageRow(url, fields)).returning();
  if (!row) throw new Error("Нет страницы");
  return row;
}

async function snapshot(db: Database) {
  const [entryRows, linkRows, pageRows] = await Promise.all([
    db.select().from(entries).orderBy(entries.id),
    db.select().from(links).orderBy(links.id),
    db.select().from(bookPages).orderBy(bookPages.url),
  ]);
  return { entries: entryRows, links: linkRows, pages: pageRows };
}

async function fullSnapshot(db: Database) {
  const [topicRows, sourceRows] = await Promise.all([
    db.select().from(topics).orderBy(topics.id),
    db.select().from(sources).orderBy(sources.id),
  ]);
  return { topics: topicRows, sources: sourceRows, ...(await snapshot(db)) };
}

function cloneManifest(manifest: TransferManifest): TransferManifest {
  return {
    entryIds: [...manifest.entryIds],
    linkIds: [...manifest.linkIds],
    pageUrls: [...manifest.pageUrls],
  };
}

function sortedNumbers(values: number[]) {
  return [...values].sort((a, b) => a - b);
}

async function seedBatchBooks(db: Database, count: number) {
  const result: { id: number; url: string }[] = [];
  for (let index = 0; index < count; index++) {
    const entry = await addBook(db, {
      slug: `batch-${index}`,
      legacyId: `batch-legacy-${index}`,
      title: `Пакетная книга ${index}`,
      author: "Иванов Иван",
    });
    const url = `${AKNIGA}/batch-link-${index}`;
    await addLink(db, entry.id, url);
    await addPage(db, url, { outcome: "linked", entryId: entry.id, checkedAt: now });
    result.push({ id: entry.id, url });
  }
  return result;
}

test("переносятся только опубликованные книги и пьесы с видимой ссылкой акниги", async () => {
  const audio = await addBook(source, {
    slug: "ok-audio",
    title: "Книга один",
    author: "Иванов Иван",
  });
  const drama = await addBook(source, {
    slug: "ok-drama",
    title: "Сцена",
    author: "Петров Пётр",
    kind: "audio_drama",
  });
  const mixed = await addBook(source, {
    slug: "ok-mixed",
    title: "Смешанная",
    author: "Сидоров Семён",
  });
  await source.insert(links).values([
    linkRow(audio.id, `${AKNIGA}/audio`),
    linkRow(drama.id, `${AKNIGA}/drama`),
    linkRow(mixed.id, `${AKNIGA}/mixed-akniga`, { position: 0 }),
    linkRow(mixed.id, `${AKNIGA}/mixed-librivox`, {
      position: 1,
      sourceId: "librivox",
      basis: "free_license",
    }),
    linkRow(mixed.id, `${AKNIGA}/mixed-hidden`, {
      position: 2,
      hiddenAt: now,
      hiddenReason: "Жалоба",
    }),
  ]);
  const review = await addBook(source, {
    slug: "review",
    title: "На проверке",
    author: "Автор Один",
    status: "review",
  });
  const rejected = await addBook(source, {
    slug: "rejected",
    title: "Отказ",
    author: "Автор Два",
    status: "rejected",
  });
  const podcast = await addBook(source, {
    slug: "podcast",
    title: "Подкаст",
    author: "Автор Три",
    kind: "podcast",
  });
  const youtube = await addBook(source, {
    slug: "youtube",
    title: "Видео",
    author: "Автор Четыре",
    kind: "youtube",
  });
  const hiddenOnly = await addBook(source, {
    slug: "hidden-only",
    title: "Только скрытая",
    author: "Автор Пять",
  });
  const otherOnly = await addBook(source, {
    slug: "other-only",
    title: "Только чужая",
    author: "Автор Шесть",
  });
  await source.insert(links).values([
    linkRow(review.id, `${AKNIGA}/review`),
    linkRow(rejected.id, `${AKNIGA}/rejected`),
    linkRow(podcast.id, `${AKNIGA}/podcast`),
    linkRow(youtube.id, `${AKNIGA}/youtube`),
    linkRow(hiddenOnly.id, `${AKNIGA}/hidden-only`, {
      hiddenAt: now,
      hiddenReason: "Жалоба",
    }),
    linkRow(otherOnly.id, `${AKNIGA}/other-only`, {
      sourceId: "librivox",
      basis: "free_license",
    }),
  ]);
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 3, addedLinks: 0, newLinks: 3, newPages: 0 });
  const targetEntries = await target.select().from(entries);
  expect(targetEntries.map((row) => row.title).sort()).toEqual(
    ["Книга один", "Сцена", "Смешанная"].sort(),
  );
  const targetLinks = await target.select().from(links);
  expect(targetLinks.map((row) => row.url).sort()).toEqual(
    [`${AKNIGA}/audio`, `${AKNIGA}/drama`, `${AKNIGA}/mixed-akniga`].sort(),
  );
  expect(report.manifest.entryIds).toHaveLength(3);
  expect(report.manifest.linkIds).toHaveLength(3);
  expect(report.manifest.pageUrls).toEqual([]);
});

test("занятый адрес и запрещённая страница не добавляют ссылку, книга без ссылок не заводится", async () => {
  const existing = await addBook(target, {
    slug: "existing-target",
    legacyId: "old-1",
    title: "Целевая",
    author: "Иванов Иван",
  });
  const existingUrl = `${AKNIGA}/existing-link`;
  await addLink(target, existing.id, existingUrl);
  const blockedOnly = `${AKNIGA}/blocked-only`;
  const blockedPartly = `${AKNIGA}/blocked-partly`;
  await target.insert(bookPages).values([
    pageRow(blockedOnly, { outcome: "blocked", reason: "Жалоба", entryId: null, checkedAt: now }),
    pageRow(blockedPartly, {
      outcome: "blocked",
      reason: "Запрет",
      entryId: null,
      checkedAt: now,
    }),
  ]);
  const blockedBook = await addBook(source, {
    slug: "blocked-book",
    title: "Запрещённая",
    author: "Петров Пётр",
  });
  await addLink(source, blockedBook.id, blockedOnly);
  const partialBook = await addBook(source, {
    slug: "partial-book",
    title: "Частично",
    author: "Сидоров Семён",
  });
  const fresh = `${AKNIGA}/partial-fresh`;
  await source
    .insert(links)
    .values([
      linkRow(partialBook.id, blockedPartly, { position: 0 }),
      linkRow(partialBook.id, fresh, { position: 1 }),
    ]);
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 1, addedLinks: 0, newLinks: 1, newPages: 0 });
  const targetEntries = await target.select().from(entries).orderBy(entries.id);
  expect(targetEntries.map((row) => row.title)).toEqual(["Целевая", "Частично"]);
  const targetLinks = await target.select().from(links).orderBy(links.id);
  expect(targetLinks.map((row) => row.url)).toEqual([existingUrl, fresh]);
  expect(targetLinks[1]?.entryId).toBe(report.manifest.entryIds[0]);
  const pages = await target.select().from(bookPages);
  expect(pages.map((row) => row.url).sort()).toEqual([blockedOnly, blockedPartly].sort());
  expect(report.manifest.pageUrls).toEqual([]);
});

test("совпадение по legacyId важнее совпадения по адресу ссылки", async () => {
  const legacyBook = await addBook(target, {
    slug: "legacy-a",
    legacyId: "L-7",
    title: "Старое имя",
    author: "Старый Автор",
  });
  await addLink(target, legacyBook.id, `${AKNIGA}/legacy-old`, { position: 4 });
  const urlBook = await addBook(target, {
    slug: "legacy-b",
    legacyId: "L-8",
    title: "Другое имя",
    author: "Другой Автор",
  });
  const sharedUrl = `${AKNIGA}/url-on-b`;
  await addLink(target, urlBook.id, sharedUrl);
  const sourceBook = await addBook(source, {
    slug: "from-source",
    legacyId: "L-7",
    title: "Новое имя",
    author: "Новый Автор",
  });
  const fresh = `${AKNIGA}/fresh-shared`;
  await source
    .insert(links)
    .values([
      linkRow(sourceBook.id, sharedUrl, { position: 0 }),
      linkRow(sourceBook.id, fresh, { position: 1 }),
    ]);
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 0, addedLinks: 1, newLinks: 1, newPages: 0 });
  const legacyLinks = await target
    .select()
    .from(links)
    .where(eq(links.entryId, legacyBook.id))
    .orderBy(links.position);
  expect(legacyLinks.map((row) => ({ url: row.url, position: row.position }))).toEqual([
    { url: `${AKNIGA}/legacy-old`, position: 4 },
    { url: fresh, position: 5 },
  ]);
  const urlLinks = await target.select().from(links).where(eq(links.entryId, urlBook.id));
  expect(urlLinks.map((row) => row.url)).toEqual([sharedUrl]);
  expect(await target.select().from(entries)).toHaveLength(2);
});

test("совпадение по адресу ссылки важнее workKey, остальные ссылки встают в конец", async () => {
  const decoy = await addBook(target, { slug: "decoy", title: "Книга", author: "Иванов Иван" });
  await addLink(target, decoy.id, `${AKNIGA}/decoy-link`);
  const urlBook = await addBook(target, {
    slug: "url-target",
    title: "Совсем другое",
    author: "Петров Пётр",
  });
  const sharedUrl = `${AKNIGA}/shared-url`;
  await target
    .insert(links)
    .values([
      linkRow(urlBook.id, sharedUrl, { position: 0 }),
      linkRow(urlBook.id, `${AKNIGA}/target-existing`, { position: 3 }),
    ]);
  const before = await snapshot(target);
  const sourceBook = await addBook(source, {
    slug: "source-url",
    legacyId: "src-url",
    title: "Книга",
    author: "Иванов Иван",
  });
  const freshOne = `${AKNIGA}/fresh-one`;
  const freshTwo = `${AKNIGA}/fresh-two`;
  await source
    .insert(links)
    .values([
      linkRow(sourceBook.id, sharedUrl, { position: 0 }),
      linkRow(sourceBook.id, freshOne, { position: 1 }),
      linkRow(sourceBook.id, freshTwo, { position: 2 }),
    ]);
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 0, addedLinks: 2, newLinks: 2, newPages: 0 });
  const targetLinks = await target
    .select()
    .from(links)
    .where(eq(links.entryId, urlBook.id))
    .orderBy(links.position);
  expect(targetLinks.map((row) => ({ url: row.url, position: row.position }))).toEqual([
    { url: sharedUrl, position: 0 },
    { url: `${AKNIGA}/target-existing`, position: 3 },
    { url: freshOne, position: 4 },
    { url: freshTwo, position: 5 },
  ]);
  const decoyLinks = await target.select().from(links).where(eq(links.entryId, decoy.id));
  expect(decoyLinks.map((row) => row.url)).toEqual([`${AKNIGA}/decoy-link`]);
  expect(await target.select().from(entries).orderBy(entries.id)).toEqual(before.entries);
  const existingIds = before.links.map((row) => row.id);
  const existingAfter = await target
    .select()
    .from(links)
    .where(inArray(links.id, existingIds))
    .orderBy(links.id);
  expect(existingAfter).toEqual(before.links);
});

test("совпадение по workKey среди книг и пьес, подкаст не считается книгой", async () => {
  const elka = await addBook(target, { slug: "elka", title: "ЁЛКА!", author: "Петров Пётр" });
  await addLink(target, elka.id, `${AKNIGA}/elka-existing`);
  const war = await addBook(target, {
    slug: "war",
    title: "Война и мир",
    author: "Лев Толстой",
    kind: "audio_drama",
  });
  await addLink(target, war.id, `${AKNIGA}/war-existing`);
  const podcast = await addBook(target, {
    slug: "podcast-same",
    title: "Книга подкаста",
    author: "Автор Один",
    kind: "podcast",
  });
  await addLink(target, podcast.id, `${AKNIGA}/podcast-link`);
  const s1 = await addBook(source, { slug: "s-elka", title: "елка", author: "Пётр Петров" });
  const u1 = `${AKNIGA}/source-elka`;
  await addLink(source, s1.id, u1);
  const s2 = await addBook(source, { slug: "s-war", title: "Война и мир!", author: "Толстой Лев" });
  const u2 = `${AKNIGA}/source-war`;
  await addLink(source, s2.id, u2);
  const s3 = await addBook(source, {
    slug: "s-podcast",
    title: "Книга подкаста",
    author: "Автор Один",
  });
  const u3 = `${AKNIGA}/source-podcast-book`;
  await addLink(source, s3.id, u3);
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 1, addedLinks: 2, newLinks: 3, newPages: 0 });
  const elkaLinks = await target
    .select()
    .from(links)
    .where(eq(links.entryId, elka.id))
    .orderBy(links.position);
  expect(elkaLinks.map((row) => row.url)).toEqual([`${AKNIGA}/elka-existing`, u1]);
  const warLinks = await target
    .select()
    .from(links)
    .where(eq(links.entryId, war.id))
    .orderBy(links.position);
  expect(warLinks.map((row) => row.url)).toEqual([`${AKNIGA}/war-existing`, u2]);
  const podcastLinks = await target.select().from(links).where(eq(links.entryId, podcast.id));
  expect(podcastLinks.map((row) => row.url)).toEqual([`${AKNIGA}/podcast-link`]);
  const created = await target.select().from(entries).where(eq(entries.slug, "s-podcast"));
  expect(created).toHaveLength(1);
  const book = created[0];
  if (!book) throw new Error("Нет новой книги");
  expect(book.id).toBe(report.manifest.entryIds[0]);
  expect(book.status).toBe("published");
  const newLinks = await target.select().from(links).where(eq(links.entryId, book.id));
  expect(newLinks.map((row) => row.url)).toEqual([u3]);
});

test("совпадение с отклонённой записью ничего не добавляет и не меняет", async () => {
  const rejectedLegacy = await addBook(target, {
    slug: "rej-legacy",
    legacyId: "R-1",
    title: "Отказ",
    author: "Иванов Иван",
    status: "rejected",
  });
  await addLink(target, rejectedLegacy.id, `${AKNIGA}/rejected-legacy-link`);
  const rejectedKey = await addBook(target, {
    slug: "rej-key",
    title: "Ключ",
    author: "Петров Пётр",
    status: "rejected",
  });
  await addLink(target, rejectedKey.id, `${AKNIGA}/rejected-key-link`);
  const before = await snapshot(target);
  const s1 = await addBook(source, {
    slug: "src-rej-1",
    legacyId: "R-1",
    title: "Другое",
    author: "Другой Автор",
  });
  const s2 = await addBook(source, {
    slug: "src-rej-2",
    title: "КЛЮЧ!",
    author: "Пётр Петров",
  });
  await source
    .insert(links)
    .values([
      linkRow(s1.id, `${AKNIGA}/src-rej-first`),
      linkRow(s2.id, `${AKNIGA}/src-rej-second`),
    ]);
  await source.insert(bookPages).values({
    url: `${AKNIGA}/src-rej-first`,
    outcome: "added",
    entryId: s1.id,
    checkedAt: now,
  });
  const report = await transferBooks(source, target);
  expect(report).toEqual({
    newBooks: 0,
    addedLinks: 0,
    newLinks: 0,
    newPages: 0,
    manifest: { entryIds: [], linkIds: [], pageUrls: [] },
  });
  expect(await snapshot(target)).toEqual(before);
});

test("новая запись переносит поля, ссылки по порядку и указывает на новые id", async () => {
  await addBook(target, { slug: "target-dummy", title: "Чужая", author: "Чужой Автор" });
  const full = await addBook(source, {
    slug: "polnaya-kniga",
    legacyId: "legacy-full",
    title: "Полная книга",
    author: "Иванов Иван, Петров Пётр",
    kind: "audio_drama",
    status: "published",
    topicId: "classic",
    note: "Заметка о книге",
    activities: ["work", "sleep"],
    sitting: "parts",
    ownerPick: true,
    cover: "polnaya-kniga",
    coverWidth: 600,
    coverHeight: 800,
    color: "#123abc",
    addedOn: "2025-05-06",
  });
  const firstUrl = `${AKNIGA}/polnaya-one`;
  const secondUrl = `${AKNIGA}/polnaya-two`;
  await source.insert(links).values(
    linkRow(full.id, secondUrl, {
      position: 1,
      narrator: null,
      durationMinutes: null,
      access: "paid",
      isSearch: true,
      basis: "free_license",
    }),
  );
  await source.insert(links).values(
    linkRow(full.id, firstUrl, {
      position: 0,
      narrator: "Петров Пётр",
      durationMinutes: 125,
      access: "free",
      isSearch: false,
      basis: "platform_rules",
    }),
  );
  await source.insert(bookPages).values({
    url: firstUrl,
    outcome: "linked",
    entryId: full.id,
    checkedAt: now,
  });
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 1, addedLinks: 0, newLinks: 2, newPages: 1 });
  const created = await target.select().from(entries).where(eq(entries.legacyId, "legacy-full"));
  expect(created).toHaveLength(1);
  const book = created[0];
  if (!book) throw new Error("Нет новой книги");
  expect(book.id).not.toBe(full.id);
  expect(book).toMatchObject({
    slug: "polnaya-kniga",
    legacyId: "legacy-full",
    title: "Полная книга",
    author: "Иванов Иван, Петров Пётр",
    note: "Заметка о книге",
    kind: "audio_drama",
    status: "published",
    topicId: "classic",
    activities: ["work", "sleep"],
    sitting: "parts",
    ownerPick: true,
    cover: "polnaya-kniga",
    coverWidth: 600,
    coverHeight: 800,
    color: "#123abc",
    addedOn: "2025-05-06",
  });
  const copied = await target
    .select()
    .from(links)
    .where(eq(links.entryId, book.id))
    .orderBy(links.position);
  expect(copied.map((row) => row.url)).toEqual([firstUrl, secondUrl]);
  expect(copied[0]).toMatchObject({
    sourceId: "akniga",
    narrator: "Петров Пётр",
    durationMinutes: 125,
    access: "free",
    isSearch: false,
    basis: "platform_rules",
    hiddenAt: null,
    hiddenReason: null,
  });
  expect(copied[1]).toMatchObject({
    sourceId: "akniga",
    narrator: null,
    durationMinutes: null,
    access: "paid",
    isSearch: true,
    basis: "free_license",
    hiddenAt: null,
    hiddenReason: null,
  });
  const firstPosition = copied[0]?.position;
  const secondPosition = copied[1]?.position;
  if (firstPosition === undefined || secondPosition === undefined) {
    throw new Error("Нет позиций ссылок");
  }
  expect(firstPosition).toBeLessThan(secondPosition);
  const pages = await target.select().from(bookPages).where(eq(bookPages.url, firstUrl));
  expect(pages).toHaveLength(1);
  expect(pages[0]).toMatchObject({ url: firstUrl, outcome: "linked", entryId: book.id });
  expect(sortedNumbers(report.manifest.entryIds)).toEqual([book.id]);
  expect(sortedNumbers(report.manifest.linkIds)).toEqual(
    sortedNumbers(copied.map((row) => row.id)),
  );
  expect(report.manifest.pageUrls).toEqual([firstUrl]);
});

test("занятый слаг заменяется свободным даже у двух конкурирующих книг", async () => {
  await addBook(target, { slug: "kniga", title: "Чужая один", author: "Чужой Один" });
  await addBook(target, { slug: "kniga-2", title: "Чужая два", author: "Чужой Два" });
  const first = await addBook(source, {
    slug: "kniga",
    legacyId: "slug-a",
    title: "Книга",
    author: "Иванов Иван",
  });
  const second = await addBook(source, {
    slug: "kniga-2",
    legacyId: "slug-b",
    title: "Книга",
    author: "Петров Пётр",
  });
  await source
    .insert(links)
    .values([linkRow(first.id, `${AKNIGA}/slug-a`), linkRow(second.id, `${AKNIGA}/slug-b`)]);
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 2, addedLinks: 0, newLinks: 2, newPages: 0 });
  const all = await target.select().from(entries);
  expect(all).toHaveLength(4);
  expect(new Set(all.map((row) => row.slug)).size).toBe(4);
  const created = all.filter((row) => row.legacyId === "slug-a" || row.legacyId === "slug-b");
  expect(created).toHaveLength(2);
  for (const book of created) {
    expect(["kniga", "kniga-2"]).not.toContain(book.slug);
    expect(book.slug.length).toBeGreaterThan(0);
    expect(book.status).toBe("published");
  }
  expect(created[0]?.slug).not.toBe(created[1]?.slug);
});

test("новая книга с тем же названием, но другим автором получает статус review", async () => {
  const existing = await addBook(target, {
    slug: "zvonar-old",
    title: "Звонарь",
    author: "Иванов Иван",
  });
  await addLink(target, existing.id, `${AKNIGA}/zvonar-old`);
  const sourceBook = await addBook(source, {
    slug: "zvonar-new",
    title: "ЗВОНАРЬ!",
    author: "Петров Пётр",
  });
  await addLink(source, sourceBook.id, `${AKNIGA}/zvonar-new`);
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 1, addedLinks: 0, newLinks: 1, newPages: 0 });
  const created = await target.select().from(entries).where(eq(entries.slug, "zvonar-new"));
  expect(created).toHaveLength(1);
  expect(created[0]?.status).toBe("review");
  const old = await target.select().from(entries).where(eq(entries.id, existing.id));
  expect(old[0]?.status).toBe("published");
});

test("страницы переносятся по исходам и ссылаются на новые записи", async () => {
  const targetBook = await addBook(target, {
    slug: "t1",
    title: "Целевая книга",
    author: "Иванов Иван",
  });
  const sharedUrl = `${AKNIGA}/shared-page-link`;
  await addLink(target, targetBook.id, sharedUrl);
  const existingPageUrl = `${AKNIGA}/existing-page`;
  await addPage(target, existingPageUrl, {
    outcome: "review",
    reason: "old",
    entryId: targetBook.id,
    checkedAt: now,
  });
  const skippedUrl = `${AKNIGA}/p-skipped`;
  const blockedUrl = `${AKNIGA}/p-blocked`;
  const linkedAbsentUrl = `${AKNIGA}/p-linked-absent`;
  const absentUrl = `${AKNIGA}/absent-link`;
  const freshUrl = `${AKNIGA}/fresh-linked-page`;
  const newLinkUrl = `${AKNIGA}/new-entry-link`;
  const s1 = await addBook(source, { slug: "s1", title: "Новая книга", author: "Петров Пётр" });
  await addLink(source, s1.id, newLinkUrl);
  const s2 = await addBook(source, { slug: "s2", title: "Привязанная", author: "Сидоров Семён" });
  await source
    .insert(links)
    .values([
      linkRow(s2.id, sharedUrl, { position: 0 }),
      linkRow(s2.id, freshUrl, { position: 1 }),
    ]);
  const s3 = await addBook(source, {
    slug: "s3",
    title: "На проверке",
    author: "Автор Три",
    status: "review",
  });
  await addLink(source, s3.id, absentUrl);
  await source.insert(bookPages).values([
    { url: skippedUrl, outcome: "skipped", reason: "short", entryId: null, checkedAt: now },
    { url: blockedUrl, outcome: "blocked", reason: "Запрет", entryId: null, checkedAt: now },
    { url: newLinkUrl, outcome: "added", entryId: s1.id, checkedAt: now },
    { url: sharedUrl, outcome: "linked", entryId: s2.id, checkedAt: later },
    {
      url: freshUrl,
      outcome: "review",
      reason: "same_title",
      entryId: s2.id,
      checkedAt: later,
    },
    { url: absentUrl, outcome: "added", entryId: s3.id, checkedAt: now },
    { url: linkedAbsentUrl, outcome: "linked", entryId: s2.id, checkedAt: now },
    {
      url: existingPageUrl,
      outcome: "skipped",
      reason: "new",
      entryId: null,
      checkedAt: later,
    },
  ]);
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 1, addedLinks: 1, newLinks: 2, newPages: 5 });
  const created = await target.select().from(entries).where(eq(entries.slug, "s1"));
  expect(created).toHaveLength(1);
  const newBook = created[0];
  if (!newBook) throw new Error("Нет новой книги");
  const pages = await target.select().from(bookPages).orderBy(bookPages.url);
  expect(pages).toHaveLength(6);
  const byUrl = new Map(pages.map((row) => [row.url, row]));
  expect(byUrl.get(skippedUrl)).toMatchObject({
    outcome: "skipped",
    reason: "short",
    entryId: null,
  });
  expect(byUrl.get(blockedUrl)).toMatchObject({
    outcome: "blocked",
    reason: "Запрет",
    entryId: null,
  });
  expect(byUrl.get(newLinkUrl)).toMatchObject({ outcome: "added", entryId: newBook.id });
  expect(byUrl.get(sharedUrl)).toMatchObject({ outcome: "linked", entryId: targetBook.id });
  expect(byUrl.get(freshUrl)).toMatchObject({
    outcome: "review",
    reason: "same_title",
    entryId: targetBook.id,
  });
  expect(byUrl.get(existingPageUrl)).toMatchObject({
    outcome: "review",
    reason: "old",
    entryId: targetBook.id,
    checkedAt: now,
  });
  expect(byUrl.has(absentUrl)).toBe(false);
  expect(byUrl.has(linkedAbsentUrl)).toBe(false);
  expect([...report.manifest.pageUrls].sort()).toEqual(
    [skippedUrl, blockedUrl, newLinkUrl, sharedUrl, freshUrl].sort(),
  );
});

test("без темы из кандидата перенос отклоняется и ничего не пишет", async () => {
  await target.delete(topics).where(eq(topics.id, "classic"));
  const oldBook = await addBook(target, {
    slug: "target-old",
    title: "Старая",
    author: "Иванов Иван",
    topicId: "fic",
  });
  await addLink(target, oldBook.id, `${AKNIGA}/target-old-link`);
  const before = await snapshot(target);
  const good = await addBook(source, {
    slug: "good",
    title: "Хорошая",
    author: "Петров Пётр",
    topicId: "fic",
  });
  await addLink(source, good.id, `${AKNIGA}/good-link`);
  const bad = await addBook(source, {
    slug: "bad",
    title: "Плохая",
    author: "Сидоров Семён",
    topicId: "classic",
  });
  await addLink(source, bad.id, `${AKNIGA}/bad-link`);
  await expect(transferBooks(source, target, { batchSize: 1 })).rejects.toThrow();
  expect(await snapshot(target)).toEqual(before);
});

test("без источника акнига в цели перенос отклоняется и ничего не пишет", async () => {
  await target.delete(sources).where(eq(sources.id, "akniga"));
  const oldBook = await addBook(target, {
    slug: "target-old-source",
    title: "Старая",
    author: "Иванов Иван",
  });
  await addLink(target, oldBook.id, `${AKNIGA}/target-old-librivox`, {
    sourceId: "librivox",
    basis: "free_license",
  });
  const before = await snapshot(target);
  const book = await addBook(source, {
    slug: "source-book",
    title: "Новая",
    author: "Петров Пётр",
  });
  await addLink(source, book.id, `${AKNIGA}/source-akniga-link`);
  await expect(transferBooks(source, target, { batchSize: 1 })).rejects.toThrow();
  expect(await snapshot(target)).toEqual(before);
});

test("повторный запуск ничего не добавляет", async () => {
  const targetBook = await addBook(target, {
    slug: "t1",
    title: "Целевая",
    author: "Иванов Иван",
  });
  const existingUrl = `${AKNIGA}/existing`;
  await addLink(target, targetBook.id, existingUrl);
  const freshNew = `${AKNIGA}/new-book-link`;
  const freshAdded = `${AKNIGA}/added-link`;
  const sourceNew = await addBook(source, {
    slug: "new-book",
    title: "Новая",
    author: "Петров Пётр",
  });
  await addLink(source, sourceNew.id, freshNew);
  const sourceMatched = await addBook(source, {
    slug: "matched",
    title: "Привязанная",
    author: "Сидоров Семён",
  });
  await source
    .insert(links)
    .values([
      linkRow(sourceMatched.id, existingUrl, { position: 0 }),
      linkRow(sourceMatched.id, freshAdded, { position: 1 }),
    ]);
  const skippedUrl = `${AKNIGA}/skip-page`;
  await source.insert(bookPages).values([
    { url: freshNew, outcome: "linked", entryId: sourceNew.id, checkedAt: now },
    { url: skippedUrl, outcome: "skipped", reason: "short", entryId: null, checkedAt: now },
  ]);
  const first = await transferBooks(source, target);
  expect(first).toMatchObject({ newBooks: 1, addedLinks: 1, newLinks: 2, newPages: 2 });
  const afterFirst = await snapshot(target);
  const second = await transferBooks(source, target);
  expect(second).toEqual({
    newBooks: 0,
    addedLinks: 0,
    newLinks: 0,
    newPages: 0,
    manifest: { entryIds: [], linkIds: [], pageUrls: [] },
  });
  expect(await snapshot(target)).toEqual(afterFirst);
});

test("пробный запуск ничего не пишет и показывает те же числа", async () => {
  const targetBook = await addBook(target, {
    slug: "t1",
    title: "Целевая",
    author: "Иванов Иван",
  });
  const existingUrl = `${AKNIGA}/dry-existing`;
  await addLink(target, targetBook.id, existingUrl);
  const newUrl = `${AKNIGA}/dry-new`;
  const addedUrl = `${AKNIGA}/dry-added`;
  const skippedUrl = `${AKNIGA}/dry-skipped`;
  const sourceNew = await addBook(source, {
    slug: "dry-new-book",
    title: "Новая",
    author: "Петров Пётр",
  });
  await addLink(source, sourceNew.id, newUrl);
  const sourceMatched = await addBook(source, {
    slug: "dry-matched",
    title: "Привязанная",
    author: "Сидоров Семён",
  });
  await source
    .insert(links)
    .values([
      linkRow(sourceMatched.id, existingUrl, { position: 0 }),
      linkRow(sourceMatched.id, addedUrl, { position: 1 }),
    ]);
  await source.insert(bookPages).values([
    { url: addedUrl, outcome: "linked", entryId: sourceMatched.id, checkedAt: now },
    { url: skippedUrl, outcome: "skipped", reason: "short", entryId: null, checkedAt: now },
  ]);
  const before = await snapshot(target);
  const dry = await transferBooks(source, target, { dryRun: true });
  expect(await snapshot(target)).toEqual(before);
  expect(dry).toMatchObject({ newBooks: 1, addedLinks: 1, newLinks: 2, newPages: 2 });
  expect(dry.manifest).toEqual({ entryIds: [], linkIds: [], pageUrls: [] });
  const real = await transferBooks(source, target);
  expect({
    newBooks: real.newBooks,
    addedLinks: real.addedLinks,
    newLinks: real.newLinks,
    newPages: real.newPages,
  }).toEqual({
    newBooks: dry.newBooks,
    addedLinks: dry.addedLinks,
    newLinks: dry.newLinks,
    newPages: dry.newPages,
  });
  expect(real.newBooks).toBe(1);
  expect(real.manifest.entryIds).toHaveLength(1);
  expect(real.manifest.linkIds).toHaveLength(2);
  expect(real.manifest.pageUrls).toHaveLength(2);
  expect(await target.select().from(entries)).toHaveLength(2);
  expect(await target.select().from(links)).toHaveLength(3);
  expect(await target.select().from(bookPages)).toHaveLength(2);
});

test("batchSize режет на транзакции, onBatch получает вставленное после коммита", async () => {
  await seedBatchBooks(source, 5);
  const batches: TransferManifest[] = [];
  const committedSizes: number[] = [];
  const report = await transferBooks(source, target, {
    batchSize: 2,
    onBatch: async (inserted) => {
      batches.push(cloneManifest(inserted));
      const committed = await target.select({ id: entries.id }).from(entries);
      committedSizes.push(committed.length);
      const ids = new Set(committed.map((row) => row.id));
      for (const id of inserted.entryIds) expect(ids.has(id)).toBe(true);
    },
  });
  expect(report).toMatchObject({ newBooks: 5, addedLinks: 0, newLinks: 5, newPages: 5 });
  expect(committedSizes).toEqual([2, 4, 5]);
  expect(batches.map((batch) => batch.entryIds.length)).toEqual([2, 2, 1]);
  expect(batches.map((batch) => batch.linkIds.length)).toEqual([2, 2, 1]);
  expect(batches.map((batch) => batch.pageUrls.length)).toEqual([2, 2, 1]);
  const unionEntryIds = sortedNumbers(batches.flatMap((batch) => batch.entryIds));
  expect(unionEntryIds).toEqual(sortedNumbers(report.manifest.entryIds));
  expect(new Set(unionEntryIds).size).toBe(5);
  const unionLinkIds = sortedNumbers(batches.flatMap((batch) => batch.linkIds));
  expect(unionLinkIds).toEqual(sortedNumbers(report.manifest.linkIds));
  expect(new Set(unionLinkIds).size).toBe(5);
  const unionPageUrls = batches.flatMap((batch) => batch.pageUrls).sort();
  expect(unionPageUrls).toEqual([...report.manifest.pageUrls].sort());
  expect(new Set(unionPageUrls).size).toBe(5);
  expect(await target.select().from(entries)).toHaveLength(5);
  expect(await target.select().from(links)).toHaveLength(5);
  expect(await target.select().from(bookPages)).toHaveLength(5);
}, 30000);

test("сбой onBatch оставляет первую порцию, повторный запуск докладывает остальное без дублей", async () => {
  await seedBatchBooks(source, 5);
  const finished: TransferManifest[] = [];
  let calls = 0;
  await expect(
    transferBooks(source, target, {
      batchSize: 2,
      onBatch: async (inserted) => {
        calls += 1;
        finished.push(cloneManifest(inserted));
        throw new Error("Остановка после первой порции");
      },
    }),
  ).rejects.toThrow("Остановка после первой порции");
  expect(calls).toBe(1);
  expect(finished).toHaveLength(1);
  const first = finished[0];
  if (!first) throw new Error("Нет первой порции");
  expect(first.entryIds).toHaveLength(2);
  const entriesAfterFailure = await target.select().from(entries).orderBy(entries.id);
  expect(sortedNumbers(entriesAfterFailure.map((row) => row.id))).toEqual(
    sortedNumbers(first.entryIds),
  );
  expect(await target.select().from(links)).toHaveLength(2);
  expect(await target.select().from(bookPages)).toHaveLength(2);
  const rest = await transferBooks(source, target);
  expect(rest).toMatchObject({ newBooks: 3, addedLinks: 0, newLinks: 3, newPages: 3 });
  const allEntries = await target.select().from(entries).orderBy(entries.id);
  expect(allEntries).toHaveLength(5);
  expect(new Set(allEntries.map((row) => row.slug)).size).toBe(5);
  expect(new Set(allEntries.map((row) => row.legacyId)).size).toBe(5);
  expect(await target.select().from(links)).toHaveLength(5);
  expect(await target.select().from(bookPages)).toHaveLength(5);
  const allEntryIds = sortedNumbers([...first.entryIds, ...rest.manifest.entryIds]);
  expect(new Set(allEntryIds).size).toBe(5);
  expect(allEntryIds).toEqual(sortedNumbers(allEntries.map((row) => row.id)));
  const allLinkIds = sortedNumbers([...first.linkIds, ...rest.manifest.linkIds]);
  expect(new Set(allLinkIds).size).toBe(5);
  const allLinks = await target.select().from(links).orderBy(links.id);
  expect(allLinkIds).toEqual(sortedNumbers(allLinks.map((row) => row.id)));
  const allPageUrls = [...first.pageUrls, ...rest.manifest.pageUrls].sort();
  expect(new Set(allPageUrls).size).toBe(5);
  const targetPageUrls = (await target.select().from(bookPages)).map((row) => row.url).sort();
  expect(allPageUrls).toEqual(targetPageUrls);
}, 30000);

test("тысяча двести книг доходят при размере порции по умолчанию", async () => {
  const total = 1200;
  const bookValues: NewEntry[] = Array.from({ length: total }, (_, index) => ({
    slug: `many-book-${index}`,
    legacyId: `many-legacy-${index}`,
    title: `Много книг ${index}`,
    author: "Иванов Иван",
    kind: "audiobook",
    status: "published",
    topicId: "fic",
    activities: [],
  }));
  const inserted: { id: number; slug: string }[] = [];
  for (let start = 0; start < bookValues.length; start += 300) {
    const rows = await source
      .insert(entries)
      .values(bookValues.slice(start, start + 300))
      .returning({ id: entries.id, slug: entries.slug });
    inserted.push(...rows);
  }
  const bySlug = new Map(inserted.map((row) => [row.slug, row.id]));
  const linkValues: NewLink[] = [];
  for (let index = 0; index < total; index++) {
    const entryId = bySlug.get(`many-book-${index}`);
    if (entryId === undefined) throw new Error(`Нет книги ${index}`);
    linkValues.push(linkRow(entryId, `${AKNIGA}/many-link-${index}`, { position: 0 }));
  }
  for (let start = 0; start < linkValues.length; start += 300) {
    await source.insert(links).values(linkValues.slice(start, start + 300));
  }
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({
    newBooks: total,
    addedLinks: 0,
    newLinks: total,
    newPages: 0,
  });
  expect(new Set(report.manifest.entryIds).size).toBe(total);
  expect(new Set(report.manifest.linkIds).size).toBe(total);
  const targetEntries = await target.select({ id: entries.id, slug: entries.slug }).from(entries);
  expect(targetEntries).toHaveLength(total);
  expect(new Set(targetEntries.map((row) => row.slug)).size).toBe(total);
  expect(await target.select({ id: links.id }).from(links)).toHaveLength(total);
}, 60000);

test("исходная база после переноса не меняется", async () => {
  const kept = await addBook(target, {
    slug: "keep-target",
    legacyId: "keep-1",
    title: "Целевая",
    author: "Иванов Иван",
  });
  await addLink(target, kept.id, `${AKNIGA}/keep-existing`);
  const freshNew = `${AKNIGA}/unchanged-new`;
  const freshAdded = `${AKNIGA}/unchanged-added`;
  const bookNew = await addBook(source, { slug: "src-new", title: "Новая", author: "Петров Пётр" });
  await addLink(source, bookNew.id, freshNew);
  const bookMatched = await addBook(source, {
    slug: "src-matched",
    legacyId: "keep-1",
    title: "Другое",
    author: "Другой Автор",
  });
  await addLink(source, bookMatched.id, freshAdded);
  const reviewBook = await addBook(source, {
    slug: "src-review",
    title: "На проверке",
    author: "Третий Автор",
    status: "review",
  });
  await addLink(source, reviewBook.id, `${AKNIGA}/unchanged-review`);
  await source.insert(bookPages).values([
    { url: freshNew, outcome: "linked", entryId: bookNew.id, checkedAt: now },
    {
      url: `${AKNIGA}/unchanged-skipped`,
      outcome: "skipped",
      reason: "short",
      entryId: null,
      checkedAt: later,
    },
  ]);
  const before = await fullSnapshot(source);
  const report = await transferBooks(source, target);
  expect(report.newBooks).toBe(1);
  expect(report.addedLinks).toBe(1);
  expect(await fullSnapshot(source)).toEqual(before);
});

test("отмена удаляет только перечисленное и оставляет запись с новой ссылкой", async () => {
  const oldBook = await addBook(target, {
    slug: "old-entry",
    legacyId: "old-legacy",
    title: "Старая",
    author: "Иванов Иван",
  });
  const oldUrl = `${AKNIGA}/old-link`;
  await addLink(target, oldBook.id, oldUrl);
  const oldPageUrl = `${AKNIGA}/old-page`;
  const oldPage = await addPage(target, oldPageUrl, {
    outcome: "review",
    reason: "old",
    entryId: oldBook.id,
    checkedAt: now,
  });
  const oldLinksBefore = await target
    .select()
    .from(links)
    .where(eq(links.entryId, oldBook.id))
    .orderBy(links.id);
  const firstUrl = `${AKNIGA}/undo-first`;
  const secondUrl = `${AKNIGA}/undo-second`;
  const addedUrl = `${AKNIGA}/undo-added`;
  const skippedUrl = `${AKNIGA}/undo-skipped`;
  const firstBook = await addBook(source, {
    slug: "undo-first",
    legacyId: "undo-1",
    title: "Первая",
    author: "Петров Пётр",
  });
  await addLink(source, firstBook.id, firstUrl);
  const secondBook = await addBook(source, {
    slug: "undo-second",
    legacyId: "undo-2",
    title: "Вторая",
    author: "Сидоров Семён",
  });
  await addLink(source, secondBook.id, secondUrl);
  const matchedBook = await addBook(source, {
    slug: "undo-matched",
    title: "Привязанная",
    author: "Смирнов Алексей",
  });
  await source
    .insert(links)
    .values([
      linkRow(matchedBook.id, oldUrl, { position: 0 }),
      linkRow(matchedBook.id, addedUrl, { position: 1 }),
    ]);
  await source.insert(bookPages).values([
    { url: firstUrl, outcome: "linked", entryId: firstBook.id, checkedAt: now },
    { url: skippedUrl, outcome: "skipped", reason: "short", entryId: null, checkedAt: now },
    {
      url: addedUrl,
      outcome: "review",
      reason: "same_title",
      entryId: matchedBook.id,
      checkedAt: later,
    },
  ]);
  const report = await transferBooks(source, target);
  expect(report).toMatchObject({ newBooks: 2, addedLinks: 1, newLinks: 3, newPages: 3 });
  const manifest = cloneManifest(report.manifest);
  const firstTarget = await target.select().from(entries).where(eq(entries.legacyId, "undo-1"));
  const secondTarget = await target.select().from(entries).where(eq(entries.legacyId, "undo-2"));
  expect(firstTarget).toHaveLength(1);
  expect(secondTarget).toHaveLength(1);
  const firstEntry = firstTarget[0];
  const secondEntry = secondTarget[0];
  if (!firstEntry || !secondEntry) throw new Error("Нет новых записей");
  expect(sortedNumbers(manifest.entryIds)).toEqual(sortedNumbers([firstEntry.id, secondEntry.id]));
  expect([...manifest.pageUrls].sort()).toEqual([firstUrl, skippedUrl, addedUrl].sort());
  const gainedUrl = `${AKNIGA}/undo-gained`;
  await addLink(target, firstEntry.id, gainedUrl, { position: 10 });
  const extraBook = await addBook(target, {
    slug: "undo-extra",
    title: "Поздняя",
    author: "Поздний Автор",
  });
  const extraUrl = `${AKNIGA}/undo-extra-link`;
  await addLink(target, extraBook.id, extraUrl);
  const extraPageUrl = `${AKNIGA}/undo-extra-page`;
  await addPage(target, extraPageUrl, {
    outcome: "skipped",
    reason: "later",
    entryId: extraBook.id,
    checkedAt: later,
  });
  await undoTransfer(target, manifest);
  const entriesAfter = await target.select().from(entries).orderBy(entries.id);
  expect(entriesAfter.map((row) => row.id)).toEqual(
    sortedNumbers([oldBook.id, firstEntry.id, extraBook.id]),
  );
  expect(entriesAfter.find((row) => row.id === oldBook.id)).toEqual(oldBook);
  const oldLinksAfter = await target
    .select()
    .from(links)
    .where(eq(links.entryId, oldBook.id))
    .orderBy(links.id);
  expect(oldLinksAfter).toEqual(oldLinksBefore);
  const linksAfter = await target.select().from(links).orderBy(links.id);
  expect(linksAfter.map((row) => row.url).sort()).toEqual([oldUrl, gainedUrl, extraUrl].sort());
  const linkByUrl = new Map(linksAfter.map((row) => [row.url, row]));
  expect(linkByUrl.get(gainedUrl)?.entryId).toBe(firstEntry.id);
  expect(linkByUrl.get(oldUrl)?.entryId).toBe(oldBook.id);
  expect(linkByUrl.get(extraUrl)?.entryId).toBe(extraBook.id);
  const pagesAfter = await target.select().from(bookPages).orderBy(bookPages.url);
  expect(pagesAfter.map((row) => row.url).sort()).toEqual([oldPageUrl, extraPageUrl].sort());
  expect(pagesAfter.find((row) => row.url === oldPageUrl)).toEqual(oldPage);
});
