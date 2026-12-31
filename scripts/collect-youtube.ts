import { mkdir, readFile } from "node:fs/promises";
import { collectYoutube, type YoutubeListed } from "@/books/collect-youtube";
import { closeDatabase, databaseTarget, isServerAddress, openTargetDatabase } from "@/db/client";

const LIST_FILE = "data/youtube-books.json";
const TIMEOUT_MS = 10_000;
const USER_AGENT = "na-sluh-collector";

/** Removes control characters, ANSI escapes included, so a foreign line cannot break the output. */
function cleanText(value: string): string {
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim();
}

function parseListed(value: unknown): YoutubeListed[] {
  if (!Array.isArray(value)) {
    throw new Error(`Файл ${LIST_FILE}: ожидается массив книг.`);
  }
  return value.map((item: unknown, index: number) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`Файл ${LIST_FILE}: элемент ${index + 1} должен быть объектом.`);
    }
    const record = item as Record<string, unknown>;
    const fields = ["videoId", "title", "author", "topic"] as const;
    for (const field of fields) {
      const fieldValue = record[field];
      if (typeof fieldValue !== "string" || fieldValue.trim() === "") {
        throw new Error(`Файл ${LIST_FILE}: у элемента ${index + 1} нет строки ${field}.`);
      }
    }
    const listed: YoutubeListed = {
      videoId: String(record.videoId).trim(),
      title: String(record.title).trim(),
      author: String(record.author).trim(),
      topic: String(record.topic).trim(),
    };
    if (record.narrator !== undefined) {
      if (typeof record.narrator !== "string") {
        throw new Error(`Файл ${LIST_FILE}: у элемента ${index + 1} чтец должен быть строкой.`);
      }
      const narrator = record.narrator.trim();
      if (narrator !== "") listed.narrator = narrator;
    }
    return listed;
  });
}

async function readListed(): Promise<YoutubeListed[]> {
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

/** Error lines name only the HTTP status: the request address carries the API key. */
function fetchYoutubeJson(url: string, fetcher: typeof fetch = fetch): Promise<unknown> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUT_MS);
  return (async () => {
    try {
      let response: Response;
      try {
        response = await fetcher(url, {
          redirect: "manual",
          headers: { "user-agent": USER_AGENT, accept: "application/json" },
          signal: controller.signal,
        });
      } catch {
        throw new Error(
          timedOut ? `API YouTube не ответил за ${TIMEOUT_MS / 1000} с` : "Нет связи с API YouTube",
        );
      }
      if (response.status < 200 || response.status >= 300) {
        await response.body?.cancel();
        throw new Error(`API YouTube ответил статусом ${response.status}`);
      }
      let text: string;
      try {
        text = await response.text();
      } catch {
        throw new Error(
          timedOut
            ? `API YouTube не ответил за ${TIMEOUT_MS / 1000} с`
            : "Ответ API YouTube не дочитан",
        );
      }
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new Error("API YouTube вернул не JSON");
      }
    } finally {
      clearTimeout(timer);
    }
  })();
}

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim() ?? "";
  if (apiKey === "") {
    console.error(
      "Не задан ключ YOUTUBE_API_KEY: укажите ключ API YouTube в переменной окружения.",
    );
    process.exitCode = 1;
    return;
  }
  const listed = await readListed();
  const target = databaseTarget();
  // A server address carries the password: only its host may be printed.
  console.log(`База: ${isServerAddress(target) ? new URL(target).hostname : target}`);
  if (!isServerAddress(target)) await mkdir(".data", { recursive: true });
  const db = await openTargetDatabase(target, { migrate: true });
  try {
    const report = await collectYoutube(
      db,
      listed,
      (url) => fetchYoutubeJson(url),
      apiKey,
      new Date(),
    );
    for (const error of report.errors) {
      console.log(`Ошибка: ${cleanText(error)}`);
    }
    console.log(
      `Итого: добавлено ${report.added}, новых ссылок ${report.linked}, обновлено ${report.updated}, скрыто ${report.hidden}, пропущено ${report.skipped}, ошибок ${report.errors.length}.`,
    );
    const read = report.added + report.linked + report.updated + report.hidden + report.skipped;
    if (report.errors.length > 0 && read === 0) process.exitCode = 1;
  } finally {
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
