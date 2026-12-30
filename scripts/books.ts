import { mkdir } from "node:fs/promises";
import {
  bookQueue,
  type QueuedBook,
  type RemovedLink,
  removedLinks,
  removeLink,
  setBookStatus,
} from "@/books/moderate";
import type { BookReviewReason } from "@/books/rules";
import { closeDatabase, databaseTarget, isServerAddress, openTargetDatabase } from "@/db/client";

const MAX_INTEGER = 2_147_483_647;

const USAGE = `Книги, собранные с akniga.

Использование:
  npm run books                           показать книги на проверке
  npm run books -- publish 3 4            опубликовать книги по номеру или адресу
  npm run books -- reject 3 4             отклонить книги по номеру или адресу
  npm run books -- hide <адрес> <причина> снять ссылку или запретить адрес
  npm run books -- hidden                 показать снятые и запрещённые ссылки`;

const REASONS: Record<BookReviewReason, string> = {
  fragment: "похоже на отрывок",
  same_title: "такое название уже есть",
};

/** Removes control characters, ANSI escapes included, so a foreign title cannot break a line. */
function cleanText(value: string): string {
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim();
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatReason(reason: string | null): string {
  if (reason === null) return "";
  if (reason === "fragment" || reason === "same_title") return REASONS[reason];
  return cleanText(reason);
}

function formatBook(book: QueuedBook): string {
  return [
    `#${book.id}`,
    cleanText(book.title),
    cleanText(book.author),
    formatReason(book.reason),
    book.url === null ? "" : cleanText(book.url),
  ].join(" | ");
}

function formatLink(link: RemovedLink): string {
  return [cleanText(link.url), cleanText(link.reason), formatDate(link.removedAt)].join(" | ");
}

function parseId(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id <= MAX_INTEGER ? id : null;
}

function parseBook(raw: string): number | string | null {
  const text = cleanText(raw);
  if (text === "") return null;
  if (/^\d+$/.test(text)) return parseId(text);
  return text;
}

function bookLabel(book: number | string): string {
  return typeof book === "number" ? `#${book}` : `«${book}»`;
}

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  if (
    command !== undefined &&
    command !== "publish" &&
    command !== "reject" &&
    command !== "hide" &&
    command !== "hidden"
  ) {
    console.error(`Неизвестная команда: ${cleanText(command)}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if ((command === "publish" || command === "reject") && args.length < 2) {
    console.error(`Укажите хотя бы одну книгу: npm run books -- ${command} 1`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (command === "hidden" && args.length > 1) {
    console.error("Команда hidden не принимает аргументов.");
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  let hideUrl = "";
  let hideReason = "";
  if (command === "hide") {
    hideUrl = cleanText(args[1] ?? "");
    hideReason = cleanText(args.slice(2).join(" "));
    if (hideUrl === "" || hideReason === "") {
      console.error("Укажите адрес и причину: npm run books -- hide https://… причина");
      console.error(USAGE);
      process.exitCode = 1;
      return;
    }
  }

  const target = databaseTarget();
  if (!isServerAddress(target)) await mkdir(".data", { recursive: true });
  const db = await openTargetDatabase(target, { migrate: true });
  try {
    if (command === undefined) {
      const queue = await bookQueue(db);
      if (queue.length === 0) {
        console.log("Очередь пуста.");
        return;
      }
      for (const book of queue) {
        console.log(formatBook(book));
      }
      return;
    }

    if (command === "hidden") {
      const links = await removedLinks(db);
      if (links.length === 0) {
        console.log("Снятых ссылок нет.");
        return;
      }
      for (const link of links) {
        console.log(formatLink(link));
      }
      return;
    }

    if (command === "hide") {
      const result = await removeLink(db, hideUrl, hideReason, new Date());
      if (result === "hidden") {
        console.log(`Ссылка скрыта: ${hideUrl}`);
      } else {
        console.log(`Ссылки в каталоге не было, адрес заблокирован: ${hideUrl}`);
      }
      return;
    }

    const status = command === "publish" ? "published" : "rejected";
    let failed = false;
    for (const raw of args.slice(1)) {
      const book = parseBook(raw);
      if (book === null) {
        console.error(`Неверная книга: ${cleanText(raw)}`);
        failed = true;
        continue;
      }
      const changed = await setBookStatus(db, book, status);
      if (!changed) {
        console.error(`Книга ${bookLabel(book)} не найдена.`);
        failed = true;
        continue;
      }
      console.log(
        command === "publish"
          ? `Книга ${bookLabel(book)} опубликована.`
          : `Книга ${bookLabel(book)} отклонена.`,
      );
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
