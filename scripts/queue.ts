import { mkdir } from "node:fs/promises";
import { closeDatabase, databaseTarget, isServerAddress, openTargetDatabase } from "@/db/client";
import type { ReviewReason } from "@/podcasts/plan";
import { decideEpisode, type QueuedEpisode, reviewQueue } from "@/podcasts/queue";

const MAX_INTEGER = 2_147_483_647;

const USAGE = `Очередь выпусков подкастов.

Использование:
  npm run queue                  показать очередь на проверку
  npm run queue -- publish 3 4   опубликовать выпуски
  npm run queue -- reject 3 4    отклонить выпуски`;

const REASONS: Record<ReviewReason, string> = {
  no_date: "нет даты",
  future_date: "дата в будущем",
  trailer: "трейлер",
  short: "короткий",
  repeat: "повтор",
};

/** Removes control characters, ANSI escapes included, so a foreign title cannot break a line. */
function cleanText(value: string): string {
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim();
}

function formatDate(date: Date | null): string {
  return date === null ? "без даты" : date.toISOString().slice(0, 10);
}

function formatReason(reason: ReviewReason | null): string {
  return reason === null ? "" : REASONS[reason];
}

function formatEpisode(episode: QueuedEpisode): string {
  return [
    `#${episode.id}`,
    cleanText(episode.show),
    formatDate(episode.publishedAt),
    formatReason(episode.reason),
    cleanText(episode.title),
    cleanText(episode.url),
  ].join(" | ");
}

function parseId(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id <= MAX_INTEGER ? id : null;
}

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  if (command !== undefined && command !== "publish" && command !== "reject") {
    console.error(`Неизвестная команда: ${cleanText(command)}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (command !== undefined && args.length < 2) {
    console.error(`Укажите хотя бы один номер выпуска: npm run queue -- ${command} 1`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const target = databaseTarget();
  if (!isServerAddress(target)) await mkdir(".data", { recursive: true });
  const db = await openTargetDatabase(target, { migrate: true });
  try {
    if (command === undefined) {
      const queue = await reviewQueue(db);
      if (queue.length === 0) {
        console.log("Очередь пуста.");
        return;
      }
      for (const episode of queue) {
        console.log(formatEpisode(episode));
      }
      return;
    }

    const status = command === "publish" ? "published" : "rejected";
    let failed = false;
    for (const raw of args.slice(1)) {
      const id = parseId(raw);
      if (id === null) {
        console.error(`Неверный номер выпуска: ${cleanText(raw)}`);
        failed = true;
        continue;
      }
      const decided = await decideEpisode(db, id, status);
      if (!decided) {
        console.error(`Выпуск ${id} не найден.`);
        failed = true;
        continue;
      }
      console.log(command === "publish" ? `Выпуск ${id} опубликован.` : `Выпуск ${id} отклонён.`);
    }
    if (failed) process.exitCode = 1;
  } finally {
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
