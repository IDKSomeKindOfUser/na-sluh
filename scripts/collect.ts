import { mkdir, readFile } from "node:fs/promises";
import { closeDatabase, databaseTarget, isServerAddress, openTargetDatabase } from "@/db/client";
import { collectFeeds, type PodcastFeed } from "@/podcasts/collect";
import { fetchFeed } from "@/podcasts/fetch";

const FEEDS_FILE = "data/podcast-feeds.json";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseFeeds(value: unknown): PodcastFeed[] {
  if (!Array.isArray(value)) {
    throw new Error(`Файл ${FEEDS_FILE}: ожидается массив объектов с полями slug и url.`);
  }
  return value.map((item: unknown, index: number) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`Файл ${FEEDS_FILE}: элемент ${index + 1} должен быть объектом.`);
    }
    const { slug, url } = item as Record<string, unknown>;
    if (typeof slug !== "string" || slug.trim() === "") {
      throw new Error(`Файл ${FEEDS_FILE}: у элемента ${index + 1} нет строки slug.`);
    }
    if (typeof url !== "string" || url.trim() === "") {
      throw new Error(`Файл ${FEEDS_FILE}: у элемента ${index + 1} нет строки url.`);
    }
    return { slug, url };
  });
}

async function readFeeds(): Promise<PodcastFeed[]> {
  let text: string;
  try {
    text = await readFile(FEEDS_FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(
        `Файл ${FEEDS_FILE} не найден. Создайте его: массив объектов вида { "slug": "…", "url": "https://…" }.`,
      );
    }
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Файл ${FEEDS_FILE} не является корректным JSON.`);
  }
  return parseFeeds(parsed);
}

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const feeds = await readFeeds();
  const target = databaseTarget();
  if (!isServerAddress(target)) await mkdir(".data", { recursive: true });
  const db = await openTargetDatabase(target, { migrate: true });
  try {
    const reports = await collectFeeds(db, feeds, fetchFeed, new Date());
    let added = 0;
    let review = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    for (const report of reports) {
      if ("error" in report) {
        failed++;
        console.log(`Лента ${report.slug}: ошибка — ${report.error}`);
        continue;
      }
      added += report.added;
      review += report.review;
      updated += report.updated;
      skipped += report.skipped;
      console.log(
        `Лента ${report.slug}: добавлено ${report.added}, на проверку ${report.review}, обновлено ${report.updated}, пропущено ${report.skipped}.`,
      );
    }
    console.log(
      `Итого: добавлено ${added}, на проверку ${review}, обновлено ${updated}, пропущено ${skipped}, ошибок ${failed}.`,
    );
    if (failed > 0) process.exitCode = 1;
  } finally {
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(message(error));
  process.exitCode = 1;
});
