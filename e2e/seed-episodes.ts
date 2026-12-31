import { and, eq } from "drizzle-orm";
import {
  closeDatabase,
  databaseTarget,
  isServerAddress,
  openTargetDatabase,
} from "../src/db/client";
import { entries, episodes } from "../src/db/schema";

/** «Подкаст о машинном обучении» from data/legacy-items.json: published podcast after db:import. */
const SEED_SLUG = "podkast-o-mashinnom-obuchenii";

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
  } finally {
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
