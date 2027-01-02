import { eq, sql } from "drizzle-orm";
import { afterAll, expect, test } from "vitest";
import type { CoverFacts, LegacyData, LegacyItem, LinkFacts } from "@/catalog/legacy";
import { importLegacy, prepareLegacy } from "@/catalog/legacy";
import { closeDatabase, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import coversJson from "../data/covers.json";
import rawItemsJson from "../data/legacy-items.json";
import linkFactsJson from "../data/link-facts.json";

const rawItems = rawItemsJson as LegacyItem[];
const realCovers = coversJson as Record<string, CoverFacts>;
const realFacts = linkFactsJson as Record<string, LinkFacts>;
const FULL_DATA: LegacyData = { items: rawItems, covers: realCovers, linkFacts: realFacts };

function makeItem(overrides: Partial<LegacyItem> & { t: string; u: string }): LegacyItem {
  return { c: "games", k: "yt", l: "h", by: "Автор", n: "Текст", a: ["work"], ...overrides };
}

function dataFor(items: LegacyItem[], overrides: Partial<LegacyData> = {}): LegacyData {
  const covers: Record<string, CoverFacts> = {};
  for (const item of items) {
    if (item.img) covers[item.img] = { width: 360, height: 360, color: "#112233" };
  }
  return { items, covers, linkFacts: {}, ...overrides };
}

function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as Error & { cause?: unknown }).cause;
  return cause === undefined ? error.message : `${error.message} ${errorText(cause)}`;
}

async function expectRejectsWith(promise: Promise<unknown>, part: string): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  expect(errorText(caught)).toContain(part);
}

type OpenedDatabase = Awaited<ReturnType<typeof openDatabase>>;

async function snapshot(database: OpenedDatabase) {
  return {
    topics: await database.select().from(topics).orderBy(topics.position),
    sources: await database.select().from(sources).orderBy(sources.id),
    entries: await database.select().from(entries).orderBy(entries.id),
    links: await database.select().from(links).orderBy(links.id),
  };
}

async function openShared() {
  const db = await openDatabase();
  try {
    const result = await importLegacy(db, FULL_DATA);
    const expected = prepareLegacy(FULL_DATA);
    return { db, result, expected };
  } catch (error) {
    await closeDatabase(db);
    throw error;
  }
}

let sharedPromise: ReturnType<typeof openShared> | undefined;

const shared = () => (sharedPromise ??= openShared());

afterAll(async () => {
  await sharedPromise?.then(
    ({ db }) => closeDatabase(db),
    () => undefined,
  );
});

function linkLine(row: typeof links.$inferSelect | undefined) {
  return (
    row &&
    `${row.entryId}|${row.sourceId}|${row.position}|${row.access}|${row.isSearch}|${row.narrator ?? ""}|${row.durationMinutes ?? ""}|${row.basis ?? ""}`
  );
}

test("первый запуск пишет 102 записи, 131 ссылку, 16 тем и 6 источников", async () => {
  const { db, result } = await shared();
  expect(result).toEqual({ entries: 102, links: 131 });
  expect(await db.select().from(entries)).toHaveLength(102);
  expect(await db.select().from(links)).toHaveLength(131);
  expect(await db.select().from(topics)).toHaveLength(16);
  expect(await db.select().from(sources)).toHaveLength(6);
});

test("заполняет 16 тем по порядку и 6 источников", async () => {
  const { db } = await shared();
  const topicRows = await db.select().from(topics).orderBy(topics.position);
  expect(topicRows.map((row) => `${row.position}|${row.id}|${row.name}`)).toEqual(
    `0|games|Игры; 1|film|Кино; 2|ai|AI; 3|sci|Наука; 4|hist|История;
5|biz|Бизнес; 6|fic|Художка; 7|detective|Детективы; 8|fantasy|Фантастика и фэнтези;
9|classic|Классика; 10|psychology|Психология; 11|health|Здоровье; 12|travel|Путешествия;
13|languages|Языки; 14|kids|Детское; 15|culture|Культура`.split(/;\s*/),
  );
  const sourceRows = await db.select().from(sources).orderBy(sources.id);
  expect(sourceRows.map((row) => `${row.id}|${row.name}|${row.host}`)).toEqual(
    `akniga|akniga|akniga.org; knigavuhe|knigavuhe|knigavuhe.org; litres|Литрес|www.litres.ru;
yandex-books|Яндекс Книги|books.yandex.ru; yandex-music|Яндекс Музыка|music.yandex.ru;
youtube|YouTube|www.youtube.com`.split(/;\s*/),
  );
});

test("поля записей из базы совпадают со старыми данными", async () => {
  const { db, expected } = await shared();
  const rows = await db.select().from(entries).orderBy(entries.id);
  expect(rows).toHaveLength(102);
  const byLegacy = new Map(rows.map((row) => [row.legacyId, row]));
  for (const [index, item] of rawItems.entries()) {
    const row = byLegacy.get(item.t);
    if (!row) throw new Error(`нет записи ${item.t}`);
    const exp = expected[index]?.entry;
    if (!exp) throw new Error(`нет подготовленной записи ${item.t}`);
    expect(
      `${row.legacyId}|${row.title}|${row.author}|${row.note}|${row.topicId}|${row.addedOn ?? ""}`,
    ).toBe(`${item.t}|${item.t}|${item.by}|${item.n}|${item.c}|${item.d ?? ""}`);
    expect(
      `${row.activities?.join(",")}|${row.slug}|${row.kind}|${row.sitting}|${row.status}|${row.ownerPick}`,
    ).toBe(`${item.a.join(",")}|${exp.slug}|${exp.kind}|${exp.sitting}|${exp.status}|true`);
    const cover = item.img ? realCovers[item.img] : undefined;
    if (item.img && !cover) throw new Error(`нет обложки ${item.img}`);
    expect(
      `${row.cover ?? ""}|${row.coverWidth ?? ""}|${row.coverHeight ?? ""}|${row.color ?? ""}`,
    ).toBe(item.img && cover ? `${item.img}|${cover.width}|${cover.height}|${cover.color}` : "|||");
  }
  expect(rows.filter((row) => row.status === "published")).toHaveLength(99);
  expect(
    rows
      .filter((row) => row.status === "review")
      .map((row) => row.title)
      .sort(),
  ).toEqual(["Достающее звено", "Жизнь 3.0", "Корпорация гениев"].sort());
});

test("поля ссылок из базы совпадают с подготовленными строками", async () => {
  const { db, expected } = await shared();
  const entryRows = await db.select().from(entries);
  const linkRows = await db.select().from(links).orderBy(links.id);
  expect(linkRows).toHaveLength(131);
  expect(linkRows.filter((link) => link.hiddenAt !== null)).toHaveLength(11);
  const idByLegacy = new Map(entryRows.map((row) => [row.legacyId, row.id]));
  for (const preparedEntry of expected) {
    const legacyId = preparedEntry.entry.legacyId;
    if (legacyId == null) throw new Error("нет legacyId");
    const entryId = idByLegacy.get(legacyId);
    if (entryId === undefined) throw new Error("нет записи для ссылок");
    const actual = linkRows
      .filter((link) => link.entryId === entryId)
      .sort((a, b) => a.position - b.position);
    expect(actual).toHaveLength(preparedEntry.links.length);
    for (const [index, exp] of preparedEntry.links.entries()) {
      const link = actual[index];
      if (!link) throw new Error(`нет ссылки ${index}`);
      expect(
        `${link.url}|${link.sourceId}|${link.position}|${link.access}|${link.isSearch}|${link.basis ?? ""}|${link.narrator ?? ""}|${link.durationMinutes ?? ""}`,
      ).toBe(
        `${exp.url}|${exp.sourceId}|${exp.position}|${exp.access}|${exp.isSearch ?? false}|${exp.basis ?? ""}|${exp.narrator ?? ""}|${exp.durationMinutes ?? ""}`,
      );
      if (exp.hiddenAt) {
        expect(link.hiddenAt).toBeInstanceOf(Date);
        expect(link.hiddenReason?.length ?? 0).toBeGreaterThan(0);
      } else {
        expect(link.hiddenAt).toBeNull();
        expect(link.hiddenReason).toBeNull();
      }
    }
  }
});

test("повторный запуск не добавляет строк и сохраняет id", async () => {
  const db = await openDatabase();
  try {
    const first = await importLegacy(db, FULL_DATA);
    expect(first).toEqual({ entries: 102, links: 131 });
    const before = await snapshot(db);
    expect(await importLegacy(db, FULL_DATA)).toEqual(first);
    expect(await snapshot(db)).toEqual(before);
  } finally {
    await closeDatabase(db);
  }
});

test("повторный запуск сохраняет правки владельца", async () => {
  const db = await openDatabase();
  try {
    const kv = "owner-kv";
    const kvUrl = `https://knigavuhe.org/book/${kv}/`;
    const item = makeItem({ t: "Владелец", k: "book", l: "l", u: "https://akniga.org/o", kv });
    const data = dataFor([item]);
    expect(await importLegacy(db, data)).toEqual({ entries: 1, links: 2 });
    await db
      .update(entries)
      .set({ status: "rejected", slug: "vladelec-smenil-adres" })
      .where(eq(entries.legacyId, item.t));
    const hiddenAt = new Date("2026-12-20T12:00:00.000Z");
    await db
      .update(links)
      .set({ hiddenAt, hiddenReason: "скрыто владельцем" })
      .where(eq(links.url, item.u));
    await db
      .update(links)
      .set({ basis: "author", hiddenAt: null, hiddenReason: null })
      .where(eq(links.url, kvUrl));
    expect(await importLegacy(db, data)).toEqual({ entries: 1, links: 2 });
    expect(await db.select().from(entries)).toHaveLength(1);
    expect(await db.select().from(links)).toHaveLength(2);
    const [entry] = await db.select().from(entries).where(eq(entries.legacyId, item.t));
    expect(entry?.status).toBe("rejected");
    expect(entry?.slug).toBe("vladelec-smenil-adres");
    const [hiddenLink] = await db.select().from(links).where(eq(links.url, item.u));
    expect(hiddenLink?.basis).toBe("platform_rules");
    expect(hiddenLink?.hiddenAt).toEqual(hiddenAt);
    expect(hiddenLink?.hiddenReason).toBe("скрыто владельцем");
    const [openedLink] = await db.select().from(links).where(eq(links.url, kvUrl));
    expect(openedLink?.basis).toBe("author");
    expect(openedLink?.hiddenAt).toBeNull();
    expect(openedLink?.hiddenReason).toBeNull();
  } finally {
    await closeDatabase(db);
  }
});

test("повторный запуск обновляет содержимое, не меняя slug, основу и скрытие", async () => {
  const db = await openDatabase();
  try {
    const urlA = "https://www.youtube.com/@peremeny/videos";
    const urlB = "https://music.yandex.ru/album/777";
    const agPath = "peremeny-ag";
    const agUrl = `https://akniga.org/${agPath}`;
    const kvUrl = "https://knigavuhe.org/book/new-kv/";
    const initialItem: LegacyItem = {
      c: "games",
      k: "yt",
      l: "h",
      t: "Запись для обновления",
      by: "Автор 1",
      n: "Первое описание",
      a: ["train", "work"],
      u: urlA,
      y: urlB,
      ag: agPath,
      img: "cover-1",
      d: "2026-11-19",
    };
    const initialData = dataFor([initialItem], {
      linkFacts: {
        [urlA]: { narrator: "Чтец 1", durationMinutes: 10 },
        [urlB]: { narrator: "Чтец Б", durationMinutes: 50 },
        [agUrl]: { narrator: "Чтец А", durationMinutes: 15 },
      },
    });
    expect(await importLegacy(db, initialData)).toEqual({ entries: 1, links: 3 });
    const [entryBefore] = await db.select().from(entries);
    if (!entryBefore) throw new Error("нет записи после первого запуска");
    await db.update(entries).set({ slug: "adres-vladelca" }).where(eq(entries.id, entryBefore.id));
    await db.update(links).set({ sourceId: "litres" }).where(eq(links.url, urlA));
    const [oldYBefore] = await db.select().from(links).where(eq(links.url, urlB));

    const updatedItem: LegacyItem = {
      ...initialItem,
      c: "sci",
      k: "book",
      l: "l",
      by: "Автор 2",
      n: "Второе описание",
      a: ["sleep", "cook"],
      y: undefined,
      kv: "new-kv",
      img: "cover-2",
      d: "2026-12-05",
      s: 1,
      p: 1,
    };
    const updatedData = dataFor([updatedItem], {
      covers: { "cover-2": { width: 500, height: 640, color: "#aabbcc" } },
      linkFacts: {
        [urlA]: { narrator: "Чтец 2", durationMinutes: 22 },
        [kvUrl]: { narrator: "Чтец KV", durationMinutes: 44 },
      },
    });
    expect(await importLegacy(db, updatedData)).toEqual({ entries: 1, links: 3 });
    const entryRows = await db.select().from(entries);
    expect(entryRows).toHaveLength(1);
    const entry = entryRows[0];
    if (!entry) throw new Error("нет записи после обновления");
    expect(
      `${entry.id}|${entry.slug}|${entry.title}|${entry.legacyId}|${entry.author}|${entry.note}|${entry.kind}|${entry.topicId}|${entry.activities?.join(",")}|${entry.sitting}|${entry.cover}|${entry.coverWidth}|${entry.coverHeight}|${entry.color}|${entry.addedOn}|${entry.status}`,
    ).toBe(
      `${entryBefore.id}|adres-vladelca|Запись для обновления|Запись для обновления|Автор 2|Второе описание|audiobook|sci|sleep,cook|parts|cover-2|500|640|#aabbcc|2026-12-05|published`,
    );

    const linkRows = await db.select().from(links).orderBy(links.id);
    expect(linkRows).toHaveLength(4);
    const byUrl = new Map(linkRows.map((row) => [row.url, row]));
    expect(linkLine(byUrl.get(urlA))).toBe(
      `${entry.id}|youtube|0|paid|true|Чтец 2|22|official_platform`,
    );
    expect(byUrl.get(urlA)).toMatchObject({ hiddenAt: null, hiddenReason: null });
    expect(linkLine(byUrl.get(agUrl))).toBe(`${entry.id}|akniga|1|free|false|||platform_rules`);
    expect(linkLine(byUrl.get(kvUrl))).toBe(`${entry.id}|knigavuhe|2|free|false|Чтец KV|44|`);
    const kvLink = byUrl.get(kvUrl);
    expect(kvLink?.hiddenAt).toBeInstanceOf(Date);
    expect(kvLink?.hiddenReason?.length ?? 0).toBeGreaterThan(0);
    expect(byUrl.get(urlB)).toEqual(oldYBefore);
  } finally {
    await closeDatabase(db);
  }
});

test("ссылка другой записи остаётся как была, чужие строки не удаляются", async () => {
  const db = await openDatabase();
  try {
    const ownedUrl = "https://akniga.org/owned-address";
    const manualUrl = "https://www.litres.ru/audiobook/chuzhaya/";
    const firstItem = makeItem({ t: "Запись А", k: "book", u: ownedUrl });
    expect(await importLegacy(db, dataFor([firstItem]))).toEqual({ entries: 1, links: 1 });
    const [manual] = await db
      .insert(entries)
      .values({
        slug: "chuzhaya-zapis",
        kind: "podcast",
        title: "Чужая запись",
        author: "Чужой автор",
        topicId: "games",
        activities: ["work"],
      })
      .returning();
    if (!manual) throw new Error("не создалась чужая запись");
    await db
      .update(links)
      .set({ entryId: manual.id, sourceId: "litres", position: 5, basis: "author" })
      .where(eq(links.url, ownedUrl));
    await db.insert(links).values({
      entryId: manual.id,
      sourceId: "litres",
      url: manualUrl,
      position: 0,
      access: "paid",
      basis: "official_platform",
    });
    const [manualEntryBefore] = await db.select().from(entries).where(eq(entries.id, manual.id));
    const [ownedLinkBefore] = await db.select().from(links).where(eq(links.url, ownedUrl));
    if (!manualEntryBefore || !ownedLinkBefore) throw new Error("не прочитались чужие строки");

    const updatedItem: LegacyItem = {
      ...firstItem,
      c: "sci",
      l: "l",
      by: "Автор 2",
      n: "Заметка 2",
      a: ["sleep"],
      s: 1,
      p: 1,
    };
    const updatedData = dataFor([updatedItem], {
      linkFacts: { [ownedUrl]: { narrator: "Новый чтец", durationMinutes: 10 } },
    });
    expect(await importLegacy(db, updatedData)).toEqual({ entries: 1, links: 1 });
    const entryRows = await db.select().from(entries).orderBy(entries.id);
    const linkRows = await db.select().from(links).orderBy(links.id);
    expect(entryRows).toHaveLength(2);
    expect(linkRows).toHaveLength(2);
    const legacy = entryRows.find((row) => row.legacyId === "Запись А");
    expect(
      `${legacy?.author}|${legacy?.note}|${legacy?.topicId}|${legacy?.activities?.join(",")}|${legacy?.sitting}`,
    ).toBe("Автор 2|Заметка 2|sci|sleep|parts");
    expect(await db.select().from(entries).where(eq(entries.id, manual.id))).toEqual([
      manualEntryBefore,
    ]);
    expect(await db.select().from(links).where(eq(links.url, ownedUrl))).toEqual([ownedLinkBefore]);
    expect(linkRows.some((row) => row.url === manualUrl && row.entryId === manual.id)).toBe(true);
  } finally {
    await closeDatabase(db);
  }
});

test("сбой базы в середине возвращает таблицы к состоянию до запуска", async () => {
  const db = await openDatabase();
  try {
    const baseItem = makeItem({
      t: "База для отката",
      k: "book",
      l: "l",
      u: "https://akniga.org/base",
    });
    expect(await importLegacy(db, dataFor([baseItem]))).toEqual({ entries: 1, links: 1 });
    const before = await snapshot(db);
    await db.execute(
      sql`ALTER TABLE links ADD CONSTRAINT links_rollback_guard CHECK (url <> 'https://akniga.org/boom')`,
    );
    const failingData = dataFor([
      { ...baseItem, by: "Новый автор", n: "Новое описание" },
      makeItem({
        t: "Запись с ошибкой базы",
        k: "book",
        l: "l",
        a: ["sleep"],
        u: "https://akniga.org/boom",
      }),
    ]);
    let failure: unknown;
    try {
      await importLegacy(db, failingData);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(Error);
    expect(errorText(failure)).toMatch(/links_rollback_guard|violates check constraint/);
    expect(await snapshot(db)).toEqual(before);
  } finally {
    await closeDatabase(db);
  }
});

test("плохие данные роняют импорт и ничего не пишут", async () => {
  const db = await openDatabase();
  try {
    const data = dataFor([
      makeItem({ t: "Хорошая запись", u: "https://akniga.org/good" }),
      makeItem({ t: "Плохая запись", u: "https://example.com/bad" }),
    ]);
    await expectRejectsWith(importLegacy(db, data), "Плохая запись");
    expect(await db.select().from(entries)).toHaveLength(0);
    expect(await db.select().from(links)).toHaveLength(0);
    expect(await db.select().from(topics)).toHaveLength(0);
    expect(await db.select().from(sources)).toHaveLength(0);
  } finally {
    await closeDatabase(db);
  }
});

test("новая запись, чей адрес уже занят другой записью, уходит на проверку", async () => {
  const db = await openDatabase();
  try {
    const url = "https://akniga.org/zanyato";
    await importLegacy(db, dataFor([makeItem({ t: "Первая", k: "book", u: url })]));
    await importLegacy(db, dataFor([makeItem({ t: "Вторая", k: "book", u: url })]));
    const rows = await db.select().from(entries).orderBy(entries.id);
    expect(rows.map((row) => `${row.title}|${row.status}`)).toEqual([
      "Первая|published",
      "Вторая|review",
    ]);
    const [link] = await db.select().from(links).where(eq(links.url, url));
    expect(link?.entryId).toBe(rows[0]?.id);
  } finally {
    await closeDatabase(db);
  }
});
