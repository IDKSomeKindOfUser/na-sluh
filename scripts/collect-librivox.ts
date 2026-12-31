import { mkdir, readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { collectLibrivox, type LibrivoxListed } from "@/books/collect-librivox";
import { closeDatabase, databaseTarget, isServerAddress, openTargetDatabase } from "@/db/client";
import { fetchFeed } from "@/podcasts/fetch";

const LIST_FILE = "data/librivox-books.json";
const PAUSE_MS = 2000;
const HOST = "librivox.org";
const USER_AGENT = "na-sluh-collector";

/** Removes control characters, ANSI escapes included, so a foreign line cannot break the output. */
function cleanText(value: string): string {
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim();
}

function parseListed(value: unknown): LibrivoxListed[] {
  if (!Array.isArray(value)) {
    throw new Error(`Файл ${LIST_FILE}: ожидается массив книг.`);
  }
  return value.map((item: unknown, index: number) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`Файл ${LIST_FILE}: элемент ${index + 1} должен быть объектом.`);
    }
    const record = item as Record<string, unknown>;
    const fields = ["id", "title", "author", "topic"] as const;
    for (const field of fields) {
      const fieldValue = record[field];
      if (typeof fieldValue !== "string" || fieldValue.trim() === "") {
        throw new Error(`Файл ${LIST_FILE}: у элемента ${index + 1} нет строки ${field}.`);
      }
    }
    return {
      id: String(record.id).trim(),
      title: String(record.title).trim(),
      author: String(record.author).trim(),
      topic: String(record.topic).trim(),
    };
  });
}

async function readListed(): Promise<LibrivoxListed[]> {
  let text: string;
  try {
    text = await readFile(LIST_FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`Файл ${LIST_FILE} не найден.`);
    }
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Файл ${LIST_FILE} не является корректным JSON.`);
  }
  return parseListed(parsed);
}

/** LibriVox only, also after redirects: a foreign site's answer would pass for the API's. */
function fetchLibrivoxJson(url: string, fetcher: typeof fetch = fetch): Promise<unknown> {
  return fetchFeed(url, async (input, init) => {
    const target = new URL(String(input));
    if (target.hostname !== HOST) {
      throw new Error(`Переадресация с librivox на ${target.hostname}`);
    }
    const headers = new Headers(init?.headers);
    headers.set("user-agent", USER_AGENT);
    return fetcher(input, { ...init, headers });
  }).then((text) => JSON.parse(text) as unknown);
}

function pause(): Promise<void> {
  return sleep(PAUSE_MS);
}

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const listed = await readListed();
  const target = databaseTarget();
  // A server address carries the password: only its host may be printed.
  console.log(`База: ${isServerAddress(target) ? new URL(target).hostname : target}`);
  if (!isServerAddress(target)) await mkdir(".data", { recursive: true });
  const db = await openTargetDatabase(target, { migrate: true });
  try {
    const report = await collectLibrivox(db, listed, fetchLibrivoxJson, pause, new Date());
    for (const error of report.errors) {
      console.log(`Ошибка: ${cleanText(error)}`);
    }
    console.log(
      `Итого: добавлено ${report.added}, новых ссылок ${report.linked}, обновлено ${report.updated}, пропущено ${report.skipped}, ошибок ${report.errors.length}.`,
    );
    const read = report.added + report.linked + report.updated + report.skipped;
    if (report.errors.length > 0 && read === 0) process.exitCode = 1;
  } finally {
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
