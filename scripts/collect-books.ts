import { mkdir } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { collectBooks, type FetchPage, findRecordings } from "@/books/collect";
import { fetchAknigaPage } from "@/books/fetch";
import { closeDatabase, databaseTarget, isServerAddress, openTargetDatabase } from "@/db/client";

const PAUSE_MS = 2000;
const NEW_PAGES = 100;
const BACKFILL_PAGES = 500;

const USAGE = `Сбор аудиокниг с akniga.

Использование:
  npm run collect:books                новые записи из последних карт сайта
  npm run collect:books -- --backfill  найти записи книг каталога во всех картах
  npm run collect:books -- --max=50    ограничить число страниц за запуск`;

/** Removes control characters, ANSI escapes included, so a foreign line cannot break the output. */
function cleanText(value: string): string {
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim();
}

const fetchPage: FetchPage = (url) => fetchAknigaPage(url);

function pause(): Promise<void> {
  return sleep(PAUSE_MS);
}

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  let backfill = false;
  let maxPages: number | null = null;
  for (const arg of process.argv.slice(2)) {
    if (arg === "--backfill") {
      backfill = true;
      continue;
    }
    if (arg.startsWith("--max=")) {
      const value = arg.slice("--max=".length);
      const parsed = /^[1-9]\d*$/.test(value) ? Number(value) : Number.NaN;
      if (!Number.isSafeInteger(parsed)) {
        console.error(`Неверное число страниц: ${cleanText(arg)}`);
        console.error(USAGE);
        process.exitCode = 1;
        return;
      }
      maxPages = parsed;
      continue;
    }
    console.error(`Неизвестный аргумент: ${cleanText(arg)}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const options = {
    now: new Date(),
    maxPages: maxPages ?? (backfill ? BACKFILL_PAGES : NEW_PAGES),
    pause,
  };

  const target = databaseTarget();
  if (!isServerAddress(target)) await mkdir(".data", { recursive: true });
  const db = await openTargetDatabase(target, { migrate: true });
  try {
    const report = backfill
      ? await findRecordings(db, fetchPage, options)
      : await collectBooks(db, fetchPage, options);
    for (const error of report.errors) {
      console.log(`Ошибка: ${cleanText(error)}`);
    }
    console.log(
      `Итого: проверено ${report.checked}, добавлено ${report.added}, на проверку ${report.review}, новых ссылок ${report.linked}, пропущено ${report.skipped}, ошибок ${report.errors.length}.`,
    );
    if (report.errors.length > 0 && report.checked === 0) process.exitCode = 1;
  } finally {
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
