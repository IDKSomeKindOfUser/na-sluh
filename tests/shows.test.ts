import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import type { CoverFacts, LegacyData, LegacyItem, LinkFacts } from "@/catalog/legacy";
import { importLegacy, prepareLegacy } from "@/catalog/legacy";
import type { PodcastShow } from "@/catalog/shows";
import { addShows } from "@/catalog/shows";
import { closeDatabase, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import coversJson from "../data/covers.json";
import itemsJson from "../data/legacy-items.json";
import factsJson from "../data/link-facts.json";
import feedsJson from "../data/podcast-feeds.json";
import showsJson from "../data/podcast-shows.json";

const LEGACY: LegacyData = {
  items: itemsJson as LegacyItem[],
  covers: coversJson as Record<string, CoverFacts>,
  linkFacts: factsJson as Record<string, LinkFacts>,
};
const SHOWS = showsJson as PodcastShow[];
const FEEDS = feedsJson as { slug: string; url: string }[];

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

function makeShow(overrides: Partial<PodcastShow> = {}): PodcastShow {
  return {
    slug: "test-show",
    title: "Тестовое шоу",
    author: "Автор",
    topicId: "ai",
    sitting: "hour",
    activities: [],
    feed: "https://feeds.example.org/test-show.xml",
    link: "https://shows.example.org/test-show",
    source: { id: "shows-example", name: "shows.example.org", host: "shows.example.org" },
    ...overrides,
  };
}

async function entryBySlug(db: Opened, slug: string) {
  const [row] = await db.select().from(entries).where(eq(entries.slug, slug));
  if (!row) throw new Error(`no entry "${slug}"`);
  return row;
}

test("настоящий список: слаги, ссылки и ленты не повторяются", () => {
  expect(new Set(SHOWS.map((show) => show.slug)).size).toBe(SHOWS.length);
  expect(new Set(SHOWS.map((show) => show.link)).size).toBe(SHOWS.length);
  expect(new Set(SHOWS.map((show) => show.feed)).size).toBe(SHOWS.length);
});

test("настоящий список: все ссылки и ленты на https", () => {
  const notHttps = SHOWS.filter(
    (show) => !show.link.startsWith("https://") || !show.feed.startsWith("https://"),
  ).map((show) => show.title);
  expect(notHttps).toEqual([]);
});

test("настоящий список: темы входят в список тем legacy.ts", async () => {
  await withCatalog(async (db) => {
    const known = new Set((await db.select({ id: topics.id }).from(topics)).map((row) => row.id));
    for (const show of SHOWS) expect(known.has(show.topicId), show.title).toBe(true);
  });
});

test("настоящий список: время прослушивания из допустимых", () => {
  const allowed = new Set(["short", "hour", "parts", null]);
  for (const show of SHOWS) expect(allowed.has(show.sitting), show.title).toBe(true);
});

test("настоящий список: 13 записей для тренировки и все короткие", () => {
  const train = SHOWS.filter((show) => show.activities.includes("train"));
  expect(train).toHaveLength(13);
  for (const show of train) {
    expect(show.activities, show.title).toEqual(["train"]);
    expect(show.sitting, show.title).toBe("short");
  }
});

test("настоящий список: слаги не повторяют старые записи", () => {
  const oldSlugs = new Set(prepareLegacy(LEGACY).map(({ entry }) => entry.slug));
  for (const show of SHOWS) expect(oldSlugs.has(show.slug), show.title).toBe(false);
});

test("настоящий список: ленты не повторяют podcast-feeds.json", () => {
  const known = new Set(FEEDS.map((feed) => feed.url));
  for (const show of SHOWS) expect(known.has(show.feed), show.title).toBe(false);
});

test("настоящий список добавляется целиком, поля и ссылка как в правиле", async () => {
  await withCatalog(async (db) => {
    expect(await addShows(db, SHOWS)).toEqual({ added: SHOWS.length, skipped: [] });

    const show = SHOWS.find((item) => item.slug === "tut-takoe-delo");
    if (!show) throw new Error("no tut-takoe-delo");
    const entry = await entryBySlug(db, show.slug);
    expect(entry).toMatchObject({
      kind: "podcast",
      status: "published",
      ownerPick: false,
      note: null,
      cover: null,
      coverWidth: null,
      coverHeight: null,
      color: null,
      legacyId: null,
      addedOn: null,
      activities: [],
      sitting: "hour",
      topicId: "detective",
      title: show.title,
      author: show.author,
    });
    const rows = await db.select().from(links).where(eq(links.entryId, entry.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      sourceId: "mave",
      url: show.link,
      position: 0,
      access: "free",
      basis: "author",
      isSearch: false,
      durationMinutes: null,
      narrator: null,
      hiddenAt: null,
      hiddenReason: null,
    });

    const trainShow = SHOWS.find((item) => item.slug === "kosmos");
    if (!trainShow) throw new Error("no kosmos");
    expect(await entryBySlug(db, trainShow.slug)).toMatchObject({
      activities: ["train"],
      sitting: "short",
    });

    const otherSources = (await db.select().from(sources)).filter((row) =>
      row.host.endsWith("youtube.com"),
    );
    expect(otherSources).toHaveLength(1);
    expect(otherSources[0]).toMatchObject({ id: "youtube", host: "www.youtube.com" });
    const youtubeShow = SHOWS.find((item) => item.link.includes("youtube.com"));
    if (!youtubeShow) throw new Error("no youtube show");
    const ytEntry = await entryBySlug(db, youtubeShow.slug);
    const [ytLink] = await db.select().from(links).where(eq(links.entryId, ytEntry.id));
    expect(ytLink?.sourceId).toBe("youtube");

    const before = {
      entries: await db.select().from(entries).orderBy(entries.id),
      links: await db.select().from(links).orderBy(links.id),
      sources: await db.select().from(sources).orderBy(sources.id),
    };
    expect(await addShows(db, SHOWS)).toEqual({ added: 0, skipped: [] });
    expect({
      entries: await db.select().from(entries).orderBy(entries.id),
      links: await db.select().from(links).orderBy(links.id),
      sources: await db.select().from(sources).orderBy(sources.id),
    }).toEqual(before);
  });
});

test("повтор слага или адреса пропускает запись и ничего не меняет", async () => {
  await withCatalog(async (db) => {
    const base = makeShow();
    await addShows(db, [base]);
    const sameSlug = makeShow({
      slug: base.slug,
      title: "Другой с тем же слагом",
      link: "https://other.example.org/second",
      source: { id: "other-example", name: "other.example.org", host: "other.example.org" },
    });
    const sameLink = makeShow({
      slug: "another-show",
      title: "Другой с тем же адресом",
    });
    const beforeEntries = await db.select().from(entries).orderBy(entries.id);
    const beforeLinks = await db.select().from(links).orderBy(links.id);
    const beforeSources = await db.select().from(sources).orderBy(sources.id);

    expect(await addShows(db, [sameSlug, sameLink])).toEqual({
      added: 0,
      skipped: [sameSlug.title, sameLink.title],
    });
    expect(await db.select().from(entries).orderBy(entries.id)).toEqual(beforeEntries);
    expect(await db.select().from(links).orderBy(links.id)).toEqual(beforeLinks);
    expect(await db.select().from(sources).orderBy(sources.id)).toEqual(beforeSources);
  });
});

test("смешанный запуск добавляет новую запись и пропускает занятые", async () => {
  await withCatalog(async (db) => {
    const base = makeShow();
    await addShows(db, [base]);
    const fresh = makeShow({
      slug: "fresh-show",
      title: "Новое шоу",
      link: "https://fresh.example.org/show",
      source: { id: "fresh-example", name: "fresh.example.org", host: "fresh.example.org" },
    });
    const sameSlug = makeShow({
      slug: base.slug,
      title: "Занятый слаг",
      link: "https://unused.example.org/first",
      source: { id: "unused-example", name: "unused.example.org", host: "unused.example.org" },
    });
    const sameLink = makeShow({
      slug: "free-slug",
      title: "Занятый адрес",
    });

    expect(await addShows(db, [fresh, sameSlug, sameLink])).toEqual({
      added: 1,
      skipped: [sameSlug.title, sameLink.title],
    });
    const added = await entryBySlug(db, fresh.slug);
    expect(added.status).toBe("published");
    const [link] = await db.select().from(links).where(eq(links.entryId, added.id));
    expect(link?.url).toBe(fresh.link);
    const allSources = await db.select().from(sources);
    expect(allSources.some((row) => row.id === "unused-example")).toBe(false);
  });
});

test("скрытая ссылка и отклонённая запись остаются как были", async () => {
  await withCatalog(async (db) => {
    const show = makeShow();
    await addShows(db, [show]);
    const entry = await entryBySlug(db, show.slug);
    await db
      .update(links)
      .set({ hiddenAt: new Date(), hiddenReason: "Жалоба" })
      .where(eq(links.url, show.link));
    await db.update(entries).set({ status: "rejected" }).where(eq(entries.id, entry.id));

    expect(await addShows(db, [show])).toEqual({ added: 0, skipped: [] });
    const [link] = await db.select().from(links).where(eq(links.url, show.link));
    expect(link?.hiddenReason).toBe("Жалоба");
    expect((await entryBySlug(db, show.slug)).status).toBe("rejected");
  });
});

test("ошибка в файле отменяет запуск и называет запись", async () => {
  await withCatalog(async (db) => {
    const good = makeShow();
    const badTopic = makeShow({
      slug: "bad-topic",
      title: "Неизвестная тема",
      topicId: "unknown",
      link: "https://shows.example.org/bad-topic",
    });
    await expect(addShows(db, [good, badTopic])).rejects.toThrow("Неизвестная тема");

    const repeatedSlug = makeShow({
      title: "Повтор слага",
      link: "https://shows.example.org/other",
    });
    await expect(addShows(db, [good, repeatedSlug])).rejects.toThrow("Повтор слага");

    const repeatedLink = makeShow({
      slug: "repeated-link",
      title: "Повтор адреса",
      feed: "https://feeds.example.org/other.xml",
    });
    await expect(addShows(db, [good, repeatedLink])).rejects.toThrow("Повтор адреса");

    const wrongHost = makeShow({
      slug: "wrong-host",
      title: "Чужой хост",
      link: "https://foreign.example.net/wrong-host",
    });
    await expect(addShows(db, [good, wrongHost])).rejects.toThrow("Чужой хост");

    const twoHostsFirst = makeShow({
      slug: "two-hosts-one",
      title: "Первый хост",
      link: "https://two.example.org/one",
      source: { id: "two-hosts", name: "Two", host: "two.example.org" },
    });
    const twoHostsSecond = makeShow({
      slug: "two-hosts-two",
      title: "Второй хост",
      link: "https://three.example.org/two",
      source: { id: "two-hosts", name: "Two", host: "three.example.org" },
    });
    await expect(addShows(db, [twoHostsFirst, twoHostsSecond])).rejects.toThrow("Второй хост");

    const existingId = makeShow({
      slug: "existing-id",
      title: "Чужой id источника",
      link: "https://other.example.org/existing-id",
      source: { id: "akniga", name: "akniga", host: "other.example.org" },
    });
    await expect(addShows(db, [good, existingId])).rejects.toThrow("Чужой id источника");

    expect(await db.select().from(entries)).toHaveLength(102);
    expect(await db.select().from(links)).toHaveLength(131);
    expect(await db.select().from(sources)).toHaveLength(6);
  });
});

test("источник ищется по хосту, в том числе под другим id", async () => {
  await withCatalog(async (db) => {
    await db.insert(sources).values({ id: "old-example", name: "Old", host: "www.example.org" });
    const viaSubdomain = makeShow({
      slug: "via-subdomain",
      title: "Через поддомен",
      link: "https://www.example.org/via-subdomain",
      source: { id: "example", name: "Example", host: "example.org" },
    });
    expect(await addShows(db, [viaSubdomain])).toEqual({ added: 1, skipped: [] });
    const entry = await entryBySlug(db, viaSubdomain.slug);
    const [link] = await db.select().from(links).where(eq(links.entryId, entry.id));
    expect(link?.sourceId).toBe("old-example");
    const rows = await db.select().from(sources);
    expect(rows.some((row) => row.id === "example")).toBe(false);
    expect(rows.filter((row) => row.host.endsWith("example.org"))).toHaveLength(1);

    const exact = makeShow({
      slug: "exact-source",
      title: "Точный хост",
      link: "https://platform.test/exact-source",
      source: { id: "platform-other-id", name: "Platform", host: "platform.test" },
    });
    await db.insert(sources).values({ id: "platform-id", name: "Platform", host: "platform.test" });
    expect(await addShows(db, [exact])).toEqual({ added: 1, skipped: [] });
    const exactEntry = await entryBySlug(db, exact.slug);
    const [exactLink] = await db.select().from(links).where(eq(links.entryId, exactEntry.id));
    expect(exactLink?.sourceId).toBe("platform-id");
    const after = await db.select().from(sources);
    expect(after.some((row) => row.id === "platform-other-id")).toBe(false);
  });
});
