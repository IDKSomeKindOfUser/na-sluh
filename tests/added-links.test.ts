import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import type { AddedLinks } from "@/catalog/added-links";
import { addLinks } from "@/catalog/added-links";
import type { CoverFacts, LegacyData, LegacyItem, LinkFacts } from "@/catalog/legacy";
import { importLegacy } from "@/catalog/legacy";
import { closeDatabase, openDatabase } from "@/db/client";
import { entries, links, sources } from "@/db/schema";
import addedJson from "../data/added-links.json";
import coversJson from "../data/covers.json";
import itemsJson from "../data/legacy-items.json";
import factsJson from "../data/link-facts.json";

const LEGACY: LegacyData = {
  items: itemsJson as LegacyItem[],
  covers: coversJson as Record<string, CoverFacts>,
  linkFacts: factsJson as Record<string, LinkFacts>,
};
const ADDED = addedJson as AddedLinks;

type Opened = Awaited<ReturnType<typeof openDatabase>>;

async function withCatalog(run: (db: Opened) => Promise<void>): Promise<void> {
  const db = await openDatabase();
  try {
    await importLegacy(db, LEGACY);
    await run(db);
  } finally {
    await closeDatabase(db);
  }
}

async function entryOf(db: Opened, title: string) {
  const [row] = await db.select().from(entries).where(eq(entries.legacyId, title));
  if (!row) throw new Error(`no entry "${title}"`);
  return row;
}

test("настоящие добавления: ссылки в конце списка, книга выходит из проверки", async () => {
  await withCatalog(async (db) => {
    expect((await entryOf(db, "Корпорация гениев")).status).toBe("review");
    expect(await addLinks(db, ADDED)).toEqual({ added: 2 });

    const book = await entryOf(db, "Корпорация гениев");
    expect(book.status).toBe("published");
    const rows = await db.select().from(links).where(eq(links.entryId, book.id));
    const audible = rows.find((row) => row.sourceId === "audible");
    expect(audible).toMatchObject({ durationMinutes: 676, access: "paid", hiddenAt: null });
    expect(audible?.position).toBe(Math.max(...rows.map((row) => row.position)));
    expect(new Set(rows.map((row) => row.position)).size).toBe(rows.length);

    expect(await db.select().from(links)).toHaveLength(133);
    expect(await db.select().from(sources)).toHaveLength(8);
    const published = await db.select().from(entries).where(eq(entries.status, "published"));
    expect(published).toHaveLength(100);
  });
});

test("повторный запуск переноса и добавлений ничего не меняет", async () => {
  await withCatalog(async (db) => {
    await addLinks(db, ADDED);
    const before = await db.select().from(links).orderBy(links.id);
    await importLegacy(db, LEGACY);
    expect(await addLinks(db, ADDED)).toEqual({ added: 0 });
    expect(await db.select().from(links).orderBy(links.id)).toEqual(before);
  });
});

test("не возвращает скрытую ссылку и снятую с сайта запись", async () => {
  await withCatalog(async (db) => {
    await addLinks(db, ADDED);
    const book = await entryOf(db, "Корпорация гениев");
    const url = ADDED.links[0]?.url ?? "";
    await db
      .update(links)
      .set({ hiddenAt: new Date(), hiddenReason: "Жалоба" })
      .where(eq(links.url, url));
    await db.update(entries).set({ status: "review" }).where(eq(entries.id, book.id));

    await addLinks(db, ADDED);

    const [link] = await db.select().from(links).where(eq(links.url, url));
    expect(link?.hiddenReason).toBe("Жалоба");
    expect((await entryOf(db, "Корпорация гениев")).status).toBe("review");
  });
});

test("отклонённая запись остаётся отклонённой и с новой ссылкой", async () => {
  await withCatalog(async (db) => {
    await db
      .update(entries)
      .set({ status: "rejected" })
      .where(eq(entries.legacyId, "Корпорация гениев"));
    await addLinks(db, ADDED);
    expect((await entryOf(db, "Корпорация гениев")).status).toBe("rejected");
  });
});

test("ошибка в одной ссылке отменяет все добавления и называет причину", async () => {
  await withCatalog(async (db) => {
    const [good] = ADDED.links;
    if (!good) throw new Error("no links");
    const wrongEntry = { ...good, entry: "Нет такой", url: "https://www.audible.com/pd/x" };
    await expect(addLinks(db, { ...ADDED, links: [good, wrongEntry] })).rejects.toThrow(
      "Нет такой",
    );
    const wrongHost = { ...good, url: "https://example.com/book" };
    await expect(addLinks(db, { ...ADDED, links: [wrongHost] })).rejects.toThrow("example.com");
    expect(await db.select().from(links)).toHaveLength(131);
    expect(await db.select().from(sources)).toHaveLength(6);
  });
});
