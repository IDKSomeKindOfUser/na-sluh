import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { parseBookPage } from "@/books/akniga";
import { collectBooks, findRecordings, SITEMAP_INDEX_URL } from "@/books/collect";
import { fetchAknigaPage } from "@/books/fetch";
import { slugMayMatch, workKey } from "@/books/match";
import { removedLinks, removeLink } from "@/books/moderate";
import { decideBook } from "@/books/rules";
import { closeDatabase, type Database, openDatabase } from "@/db/client";
import { bookPages, entries, links, sources, topics } from "@/db/schema";

const now = new Date("2026-02-01T12:00:00Z");
const site = "https://akniga.org";
const address = `${site}/ivanov-ivan-kniga`;

function bookHtml(fields: Record<string, unknown> = {}) {
  const book = {
    "@context": "https://schema.org",
    "@type": "Book",
    name: "Книга",
    author: { name: "Иванов Иван" },
    genre: "Классика",
    isAccessibleForFree: true,
    inLanguage: "ru",
    workExample: { "@type": "Audiobook", readBy: { name: "Петров Пётр" }, duration: "PT2H0M" },
    ...fields,
  };
  return `<script type="application/ld+json">${JSON.stringify(book)}</script>`;
}

describe("страница книги", () => {
  test("запись на другом языке не берётся", () => {
    const page = parseBookPage(bookHtml({ inLanguage: "en" }), address);
    expect(decideBook(page)).toEqual({ action: "skip", reason: "language" });
  });

  test("без отметки о платности сбор не считает запись бесплатной", () => {
    const html = bookHtml({ isAccessibleForFree: undefined });
    expect(() => parseBookPage(html, address, { requireAccess: true })).toThrow("платная");
  });

  test("незакрытые скрипты разбираются быстро", () => {
    const html = "<script>".repeat(30_000);
    const started = performance.now();
    expect(() => parseBookPage(html, address)).toThrow("нет описания");
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

test.each([
  [["Ильф и Петров"], ["Ильф", "Петров"]],
  [["Стругацкие Аркадий и Борис"], ["Аркадий", "Борис Стругацкие"]],
])("соавторы «%s» и «%s» дают один ключ", (page, catalogue) => {
  expect(workKey("Книга", page)).toBe(workKey("Книга", catalogue));
});

describe("адрес akniga", () => {
  test("переадресация на другой сайт не читается", async () => {
    const asked: string[] = [];
    const fetcher: typeof fetch = async (input) => {
      asked.push(String(input));
      return new Response(null, { status: 302, headers: { location: "https://example.com/x" } });
    };
    await expect(fetchAknigaPage(address, fetcher)).rejects.toThrow("akniga");
    expect(asked).toEqual([address]);
  });

  test("переадресация внутри akniga читается, с именем сборщика", async () => {
    const agents: (string | null)[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      agents.push(new Headers(init?.headers).get("user-agent"));
      return String(input) === address
        ? new Response(null, { status: 301, headers: { location: "/new" } })
        : new Response("страница");
    };
    await expect(fetchAknigaPage(address, fetcher)).resolves.toBe("страница");
    expect(agents).toEqual(Array(2).fill("na-sluh-collector/1.0 (+https://na-sluh.vercel.app)"));
  });
});

describe("жалобы", () => {
  let db: Database;

  beforeEach(async () => {
    db = await openDatabase();
    await db.insert(topics).values({ id: "classic", name: "classic", position: 0 });
    await db.insert(sources).values({ id: "akniga", name: "Акнига", host: "akniga.org" });
  }, 30000);

  afterEach(async () => {
    await closeDatabase(db);
  });

  function duringDownload(complain: () => Promise<unknown>) {
    const xml = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
    const map = `${site}/sitemap_audiobooks_1.xml`;
    return async (url: string) => {
      if (url === SITEMAP_INDEX_URL)
        return `<sitemapindex ${xml}><sitemap><loc>${map}</loc></sitemap></sitemapindex>`;
      if (url === map)
        return `<urlset ${xml}><url><loc>${address}</loc><lastmod>${now.toISOString()}</lastmod></url></urlset>`;
      await complain();
      return bookHtml();
    };
  }
  const options = { now, maxPages: 5, pause: async () => {} };
  const complaint = () => removeLink(db, address, "Жалоба", now);

  test("жалоба во время сбора новинок не теряется", async () => {
    const report = await collectBooks(db, duringDownload(complaint), options);
    expect(report).toMatchObject({ added: 0, errors: [] });
    expect(await db.select().from(entries)).toEqual([]);
    expect(await db.select().from(links)).toEqual([]);
    expect(await db.select().from(bookPages)).toMatchObject([{ outcome: "blocked" }]);
  });

  test("жалоба во время поиска записей не теряется", async () => {
    await db.insert(entries).values({
      slug: "kniga",
      title: "Книга",
      author: "Иванов Иван",
      kind: "audiobook",
      topicId: "classic",
      activities: [],
    });
    const report = await findRecordings(db, duringDownload(complaint), options);
    expect(report).toMatchObject({ linked: 0, errors: [] });
    expect(await db.select().from(links)).toEqual([]);
    expect(await db.select().from(bookPages)).toMatchObject([{ outcome: "blocked" }]);
  });

  test.each([
    "https://AKNIGA.ORG/ivanov-ivan-kniga",
    "https://www.akniga.org/ivanov-ivan-kniga/",
    "https://akniga.org/ivanov-ivan-kniga/?utm=1",
  ])("жалоба с адресом «%s» снимает ту же ссылку", async (written) => {
    const [book] = await db
      .insert(entries)
      .values({
        slug: "kniga",
        title: "Книга",
        author: "Иванов Иван",
        kind: "audiobook",
        topicId: "classic",
        activities: [],
      })
      .returning();
    if (!book) throw new Error("Нет записи");
    await db.insert(links).values({
      entryId: book.id,
      sourceId: "akniga",
      url: address,
      position: 0,
      access: "free",
      basis: "platform_rules",
    });
    expect(await removeLink(db, written, "Жалоба", now)).toBe("hidden");
    expect(await db.select().from(links).where(eq(links.url, address))).toMatchObject([
      { hiddenAt: now },
    ]);
    expect(await removedLinks(db)).toMatchObject([{ url: address }]);
  });

  test("ещё не собранный адрес записывается в обычном виде", async () => {
    expect(await removeLink(db, `https://www.akniga.org/ivanov-ivan-kniga/`, "Жалоба", now)).toBe(
      "blocked",
    );
    expect(await removedLinks(db)).toMatchObject([{ url: address }]);
  });
});

describe("после повторного ревью", () => {
  let db: Database;

  beforeEach(async () => {
    db = await openDatabase();
    await db.insert(topics).values({ id: "classic", name: "classic", position: 0 });
    await db.insert(sources).values({ id: "akniga", name: "Акнига", host: "akniga.org" });
    await db.insert(entries).values({
      slug: "kniga",
      title: "Книга",
      author: "Иванов Иван",
      kind: "audiobook",
      topicId: "classic",
      activities: [],
    });
  }, 30000);

  afterEach(async () => {
    await closeDatabase(db);
  });

  const xml = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
  const map = `${site}/sitemap_audiobooks_1.xml`;
  const pages: Record<string, string> = {
    [SITEMAP_INDEX_URL]: `<sitemapindex ${xml}><sitemap><loc>${map}</loc></sitemap></sitemapindex>`,
    [map]: `<urlset ${xml}><url><loc>${address}</loc><lastmod>${now.toISOString()}</lastmod></url></urlset>`,
    [address]: bookHtml({ inLanguage: "uk" }),
  };
  const fetchPage = async (url: string) => pages[url] ?? "";
  const options = { now, maxPages: 5, pause: async () => {} };

  test.each([
    ["новинки", collectBooks],
    ["поиск записей", findRecordings],
  ])("%s: запись на другом языке не становится ссылкой известной книги", async (_, run) => {
    expect(await run(db, fetchPage, options)).toMatchObject({ linked: 0, skipped: 1, errors: [] });
    expect(await db.select().from(links)).toEqual([]);
  });

  test.each([
    `https://www.akniga.org/ivanov-ivan-kniga/`,
    `${address}/`,
  ])("жалоба на обычный адрес снимает сохранённый «%s»", async (stored) => {
    const [book] = await db.select().from(entries);
    if (!book) throw new Error("Нет записи");
    await db.insert(links).values({
      entryId: book.id,
      sourceId: "akniga",
      url: stored,
      position: 0,
      access: "free",
      basis: "platform_rules",
    });
    expect(await removeLink(db, address, "Жалоба", now)).toBe("hidden");
    expect(await db.select().from(links)).toMatchObject([{ hiddenAt: now }]);
    expect(await db.select().from(bookPages)).toMatchObject([{ url: address }]);
  });
});

test.each([
  ["86-kuk-glen-chernyy-otryad", "Чёрный Отряд", ["Глен Кук"]],
  [
    "strugackie-arkadiy-i-boris-piknik-na-obochine",
    "Пикник на обочине",
    ["Аркадий", "Борис Стругацкие"],
  ],
])("адрес %s подходит для «%s»", (slug, title, authors) => {
  expect(slugMayMatch(`${site}/${slug}`, title, authors)).toBe(true);
});
