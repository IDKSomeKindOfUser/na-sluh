import { mkdir } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import {
  type BookReport,
  collectAllBooks,
  collectBooks,
  type FetchPage,
  findRecordings,
} from "@/books/collect";
import { fetchAknigaPage } from "@/books/fetch";
import { closeDatabase, databaseTarget, isServerAddress, openTargetDatabase } from "@/db/client";

const PAUSE_MS = 2000;
const NEW_PAGES = 100;
const BACKFILL_PAGES = 500;
const ALL_PAGES = 40000;
const PROGRESS_EVERY = 100;

const USAGE = `Сбор аудиокниг с akniga.

Использование:
  npm run collect:books                     новые записи из последних карт сайта
  npm run collect:books -- --backfill       найти записи книг каталога во всех картах
  npm run collect:books -- --max=50         ограничить число страниц за запуск
  npm run collect:books -- --all            собрать все книги сайта, карта за картой
  npm run collect:books -- --all --limit N  ограничить число страниц для --all (по умолчанию ${ALL_PAGES})
  npm run collect:books -- --all --minutes N  остановиться через N минут`;

/** Removes control characters, ANSI escapes included, so a foreign line cannot break the output. */
function cleanText(value: string): string {
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim();
}

function parseWhole(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

const fetchPage: FetchPage = (url) => fetchAknigaPage(url);

function pause(): Promise<void> {
  return sleep(PAUSE_MS);
}

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  let backfill = false;
  let all = false;
  let maxPages: number | null = null;
  let limit: number | null = null;
  let minutes: number | null = null;
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--backfill") {
      backfill = true;
      continue;
    }
    if (arg === "--all") {
      all = true;
      continue;
    }
    if (arg.startsWith("--max=")) {
      const value = arg.slice("--max=".length);
      const parsed = parseWhole(value);
      if (parsed === null) {
        console.error(`Неверное число страниц: ${cleanText(arg)}`);
        console.error(USAGE);
        process.exitCode = 1;
        return;
      }
      maxPages = parsed;
      continue;
    }
    if (arg === "--limit" || arg.startsWith("--limit=")) {
      const value = arg === "--limit" ? (args[++i] ?? "") : arg.slice("--limit=".length);
      const parsed = parseWhole(value);
      if (parsed === null) {
        console.error(`Неверное число страниц для --limit: ${cleanText(value || arg)}`);
        console.error(USAGE);
        process.exitCode = 1;
        return;
      }
      limit = parsed;
      continue;
    }
    if (arg === "--minutes" || arg.startsWith("--minutes=")) {
      const value = arg === "--minutes" ? (args[++i] ?? "") : arg.slice("--minutes=".length);
      const parsed = parseWhole(value);
      if (parsed === null) {
        console.error(`Неверное число минут для --minutes: ${cleanText(value || arg)}`);
        console.error(USAGE);
        process.exitCode = 1;
        return;
      }
      minutes = parsed;
      continue;
    }
    console.error(`Неизвестный аргумент: ${cleanText(arg)}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  if (all && backfill) {
    console.error("Флаги --all и --backfill нельзя использовать вместе.");
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (all && maxPages !== null) {
    console.error("С флагом --all число страниц задаёт --limit, а не --max.");
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (!all && limit !== null) {
    console.error("Флаг --limit используется только с --all.");
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (!all && minutes !== null) {
    console.error("Флаг --minutes используется только с --all.");
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const now = new Date();
  const common = {
    now,
    maxPages: maxPages ?? (backfill ? BACKFILL_PAGES : NEW_PAGES),
    pause,
  };

  let interrupted = false;
  const onInterrupt = () => {
    interrupted = true;
  };
  const deadline = minutes === null ? null : now.getTime() + minutes * 60_000;
  const shouldStop = () => interrupted || (deadline !== null && Date.now() >= deadline);
  let requested = 0;
  const onProgress = (report: BookReport) => {
    requested++;
    if (requested % PROGRESS_EVERY !== 0) return;
    console.log(
      `Ход сбора: проверено ${report.checked}, добавлено ${report.added}, на проверку ${report.review}, пропущено ${report.skipped}, ошибок ${report.errors.length}.`,
    );
  };
  if (all) process.on("SIGINT", onInterrupt);

  const target = databaseTarget();
  if (!isServerAddress(target)) await mkdir(".data", { recursive: true });
  const db = await openTargetDatabase(target, { migrate: true });
  try {
    const report = all
      ? await collectAllBooks(db, fetchPage, {
          ...common,
          maxPages: limit ?? ALL_PAGES,
          shouldStop,
          onProgress,
        })
      : backfill
        ? await findRecordings(db, fetchPage, common)
        : await collectBooks(db, fetchPage, common);
    for (const error of report.errors) {
      console.log(`Ошибка: ${cleanText(error)}`);
    }
    console.log(
      `Итого: проверено ${report.checked}, добавлено ${report.added}, на проверку ${report.review}, новых ссылок ${report.linked}, пропущено ${report.skipped}, ошибок ${report.errors.length}.`,
    );
    if (report.errors.length > 0 && report.checked === 0) process.exitCode = 1;
  } finally {
    if (all) process.off("SIGINT", onInterrupt);
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
