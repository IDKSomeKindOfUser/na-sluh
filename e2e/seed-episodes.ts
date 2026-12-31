import { and, eq } from "drizzle-orm";
import {
  closeDatabase,
  databaseTarget,
  isServerAddress,
  openTargetDatabase,
} from "../src/db/client";
import { entries, episodes, links, sources } from "../src/db/schema";

/** «Подкаст о машинном обучении» from data/legacy-items.json: published podcast after db:import. */
const SEED_SLUG = "podkast-o-mashinnom-obuchenii";

/** «Охота на электроовец» from data/legacy-items.json: an audiobook that gets three LibriVox chapters. */
const SEED_BOOK_SLUG = "ohota-na-elektroovets";
const SEED_BOOK_URL = "https://librivox.org/e2e-test-book/";
const SEED_BOOK_CHAPTERS: Omit<typeof episodes.$inferInsert, "entryId">[] = [
  {
    key: "librivox:990001:001",
    title: "Начало",
    durationSeconds: 615,
    url: SEED_BOOK_URL,
    audioUrl: "https://example.org/e2e/audio-101.wav",
    status: "published",
    reason: null,
  },
  {
    key: "librivox:990001:002",
    title: "Середина",
    durationSeconds: 1200,
    url: SEED_BOOK_URL,
    audioUrl: "https://example.org/e2e/audio-102.wav",
    status: "published",
    reason: null,
  },
  {
    key: "librivox:990001:003",
    title: "Конец",
    durationSeconds: 180,
    url: SEED_BOOK_URL,
    audioUrl: "https://example.org/e2e/audio-103.wav",
    status: "published",
    reason: null,
  },
];

const SEED_VIDEO_SLUG = "piknik-na-obochine";
const SEED_VIDEO_KEY = "e2eVideo001";
const SEED_VIDEO_URL = `https://www.youtube.com/watch?v=${SEED_VIDEO_KEY}`;

const LONG_TITLE =
  "Тестовый выпуск с очень длинным заголовком оченьдлинноесловобезпробеловоченьдлинноесловобезпробеловоченьдлинноесловобезпробелов";

const SEED_EPISODES: Omit<typeof episodes.$inferInsert, "entryId">[] = [
  {
    key: "e2e-pub-1",
    title: "Тестовый выпуск 1",
    publishedAt: new Date("2026-01-01T10:00:00Z"),
    durationSeconds: 45 * 60,
    url: "https://example.org/e2e/podcast-1",
    status: "published",
    reason: null,
  },
  {
    key: "e2e-pub-2",
    title: "Тестовый выпуск 2",
    publishedAt: new Date("2026-01-02T10:00:00Z"),
    durationSeconds: 30 * 60,
    url: "https://example.org/e2e/podcast-2",
    status: "published",
    reason: null,
  },
  {
    key: "e2e-pub-3",
    title: "Тестовый выпуск 3",
    publishedAt: new Date("2026-01-03T10:00:00Z"),
    durationSeconds: 20,
    url: "https://example.org/e2e/podcast-3",
    audioUrl: "https://example.org/e2e/audio-3.wav",
    status: "published",
    reason: null,
  },
  {
    key: "e2e-pub-4",
    title: LONG_TITLE,
    publishedAt: new Date("2026-01-04T10:00:00Z"),
    durationSeconds: 60 * 60,
    url: "https://example.org/e2e/podcast-4",
    status: "published",
    reason: null,
  },
  {
    key: "e2e-pub-5",
    title: "Тестовый выпуск 5",
    publishedAt: new Date("2026-01-05T10:00:00Z"),
    durationSeconds: null,
    url: "https://example.org/e2e/podcast-5",
    status: "published",
    reason: null,
  },
  {
    key: "e2e-pub-6",
    title: "Тестовый выпуск 6",
    publishedAt: new Date("2026-01-06T10:00:00Z"),
    durationSeconds: 75 * 60,
    url: "https://example.org/e2e/podcast-6",
    audioUrl: "https://example.org/e2e/audio-6.wav",
    status: "published",
    reason: null,
  },
  {
    key: "e2e-pub-7",
    title: "Тестовый выпуск 7",
    publishedAt: new Date("2026-01-07T10:00:00Z"),
    durationSeconds: 2 * 60 * 60,
    url: "https://example.org/e2e/podcast-7",
    audioUrl: "https://example.org/e2e/audio-7.wav",
    status: "published",
    reason: null,
  },
  {
    key: "e2e-review",
    title: "Тестовый выпуск на проверке",
    publishedAt: new Date("2026-01-08T10:00:00Z"),
    durationSeconds: 10 * 60,
    url: "https://example.org/e2e/podcast-review",
    status: "review",
    reason: "repeat",
  },
  {
    key: "e2e-rejected",
    title: "Тестовый выпуск отклонённый",
    publishedAt: new Date("2026-01-09T10:00:00Z"),
    durationSeconds: 5 * 60,
    url: "https://example.org/e2e/podcast-rejected",
    status: "rejected",
    reason: "trailer",
  },
];

// Скрипт запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const target = databaseTarget();
  if (isServerAddress(target)) {
    throw new Error("Сид тестовых выпусков работает только с локальной базой, не с сервером");
  }
  const db = await openTargetDatabase(target);
  try {
    const [entry] = await db
      .select({ id: entries.id })
      .from(entries)
      .where(
        and(
          eq(entries.slug, SEED_SLUG),
          eq(entries.kind, "podcast"),
          eq(entries.status, "published"),
        ),
      );
    if (entry === undefined) {
      throw new Error(`После db:import нет опубликованного подкаста ${SEED_SLUG}`);
    }
    await db.delete(episodes).where(eq(episodes.entryId, entry.id));
    await db
      .insert(episodes)
      .values(SEED_EPISODES.map((episode) => ({ ...episode, entryId: entry.id })));
    console.log(`Seeded ${SEED_EPISODES.length} test episodes for ${SEED_SLUG}`);

    const [book] = await db
      .select({ id: entries.id })
      .from(entries)
      .where(
        and(
          eq(entries.slug, SEED_BOOK_SLUG),
          eq(entries.kind, "audiobook"),
          eq(entries.status, "published"),
        ),
      );
    if (book === undefined) {
      throw new Error(`После db:import нет опубликованной книги ${SEED_BOOK_SLUG}`);
    }
    await db
      .insert(sources)
      .values({ id: "librivox", name: "LibriVox", host: "librivox.org" })
      .onConflictDoNothing();
    await db.delete(episodes).where(eq(episodes.entryId, book.id));
    await db.delete(links).where(and(eq(links.entryId, book.id), eq(links.sourceId, "librivox")));
    await db.insert(links).values({
      entryId: book.id,
      sourceId: "librivox",
      url: SEED_BOOK_URL,
      narrator: "Тестовый чтец",
      durationMinutes: 33,
      // After the main link, so the page's main button and catalogue card stay the same.
      position: 1,
      access: "free",
      isSearch: false,
      basis: "public_domain",
    });
    await db
      .insert(episodes)
      .values(SEED_BOOK_CHAPTERS.map((chapter) => ({ ...chapter, entryId: book.id })));
    console.log(`Seeded ${SEED_BOOK_CHAPTERS.length} test chapters for ${SEED_BOOK_SLUG}`);

    const [videoBook] = await db
      .select({ id: entries.id })
      .from(entries)
      .where(
        and(
          eq(entries.slug, SEED_VIDEO_SLUG),
          eq(entries.title, "Пикник на обочине"),
          eq(entries.kind, "audiobook"),
          eq(entries.status, "published"),
        ),
      );
    if (videoBook === undefined) {
      throw new Error(`После db:import нет опубликованной книги ${SEED_VIDEO_SLUG}`);
    }
    await db
      .insert(sources)
      .values({ id: "youtube", name: "YouTube", host: "youtube.com" })
      .onConflictDoNothing();
    await db
      .delete(episodes)
      .where(and(eq(episodes.entryId, videoBook.id), eq(episodes.key, SEED_VIDEO_KEY)));
    await db
      .delete(links)
      .where(and(eq(links.entryId, videoBook.id), eq(links.sourceId, "youtube")));
    await db.insert(links).values({
      entryId: videoBook.id,
      sourceId: "youtube",
      url: SEED_VIDEO_URL,
      durationMinutes: 90,
      // After the main link, so the page's main button and catalogue card stay the same.
      position: 9,
      access: "free",
      isSearch: false,
      basis: "rightsholder",
    });
    await db.insert(episodes).values({
      entryId: videoBook.id,
      key: SEED_VIDEO_KEY,
      title: "Пикник на обочине",
      durationSeconds: 5400,
      url: SEED_VIDEO_URL,
      audioUrl: null,
      status: "published",
      reason: null,
    });
    console.log(`Seeded YouTube recording for ${SEED_VIDEO_SLUG}`);
  } finally {
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
