import { mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { errorLine } from "@/books/collect";
import {
  countPublishedBooks,
  type TransferManifest,
  transferBooks,
  undoTransfer,
} from "@/books/transfer";
import {
  closeDatabase,
  type Database,
  databaseTarget,
  isServerAddress,
  openDatabase,
  openTargetDatabase,
} from "@/db/client";

const USAGE = `Перенос собранных книг akniga из одной базы в другую.

Использование:
  npm run transfer:books -- --from <папка>                  пробный запуск, без записи
  npm run transfer:books -- --from <папка> --apply          перенести книги и ссылки
  npm run transfer:books -- --from <папка> --apply --manifest <файл>
  npm run transfer:books -- --undo <манифест>               показать, что будет удалено
  npm run transfer:books -- --undo <манифест> --apply       удалить перечисленное в манифесте`;

function cleanText(value: string): string {
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim();
}

function targetLabel(target: string): string {
  return isServerAddress(target) ? "сервер" : "локальная база";
}

function defaultManifestPath(): string {
  const stamp = new Date().toISOString().replace(/:/g, "");
  return `.data/transfer/manifest-${stamp}.json`;
}

async function canonical(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
}

function samePath(first: string, second: string): boolean {
  const left = process.platform === "win32" ? first.toLowerCase() : first;
  const right = process.platform === "win32" ? second.toLowerCase() : second;
  return left === right;
}

async function protectedFolders(): Promise<string[]> {
  return [await canonical(resolve(".data/full")), await canonical(resolve(".data/full-snap"))];
}

async function targetIsProtected(target: string, protectedPaths: string[]): Promise<boolean> {
  if (isServerAddress(target)) return false;
  const folder = await canonical(target);
  return protectedPaths.some((path) => samePath(folder, path));
}

function parseManifest(raw: unknown): TransferManifest {
  const invalid = () => new Error("Неверный формат манифеста.");
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw invalid();
  const record = raw as Record<string, unknown>;
  const numbers = (value: unknown): number[] => {
    if (!Array.isArray(value)) throw invalid();
    const result: number[] = [];
    for (const item of value) {
      if (typeof item !== "number" || !Number.isInteger(item)) throw invalid();
      result.push(item);
    }
    return result;
  };
  const strings = (value: unknown): string[] => {
    if (!Array.isArray(value)) throw invalid();
    const result: string[] = [];
    for (const item of value) {
      if (typeof item !== "string") throw invalid();
      result.push(item);
    }
    return result;
  };
  return {
    entryIds: numbers(record.entryIds),
    linkIds: numbers(record.linkIds),
    pageUrls: strings(record.pageUrls),
  };
}

async function readManifest(file: string): Promise<TransferManifest> {
  const text = await readFile(file, "utf8");
  return parseManifest(JSON.parse(text) as unknown);
}

async function writeManifest(file: string, manifest: TransferManifest): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

async function runUndo(file: string, apply: boolean): Promise<void> {
  const manifest = await readManifest(file);
  if (!apply) {
    console.log("Пробный запуск отмены. Будет удалено:");
    console.log(`Записей: ${manifest.entryIds.length}`);
    console.log(`Ссылок: ${manifest.linkIds.length}`);
    console.log(`Страниц: ${manifest.pageUrls.length}`);
    return;
  }

  const target = databaseTarget();
  const protectedPaths = await protectedFolders();
  if (await targetIsProtected(target, protectedPaths)) {
    throw new Error("Цель — папка сбора, её трогать нельзя.");
  }
  console.log(`Цель: ${targetLabel(target)}`);
  const db = await openTargetDatabase(target);
  try {
    await undoTransfer(db, manifest);
  } finally {
    await closeDatabase(db);
  }
  console.log("Отмена выполнена.");
  console.log(`Записей в манифесте: ${manifest.entryIds.length}`);
  console.log(`Ссылок в манифесте: ${manifest.linkIds.length}`);
  console.log(`Страниц в манифесте: ${manifest.pageUrls.length}`);
}

async function runTransfer(
  from: string,
  apply: boolean,
  manifestArg: string | null,
): Promise<void> {
  const sourcePath = resolve(from);
  const info = await stat(sourcePath).catch(() => null);
  if (!info?.isDirectory()) {
    throw new Error("Папка источника не найдена.");
  }
  const protectedPaths = await protectedFolders();
  const sourceReal = await canonical(sourcePath);
  if (protectedPaths.some((path) => samePath(sourceReal, path))) {
    throw new Error("Эта папка занята сбором, переносить из неё нельзя.");
  }

  const target = databaseTarget();
  if (!isServerAddress(target)) {
    const targetPath = resolve(target);
    const targetReal = await canonical(targetPath);
    if (samePath(sourceReal, targetReal) || samePath(sourcePath, targetPath)) {
      throw new Error("Источник и цель — одна и та же папка.");
    }
  }
  if (await targetIsProtected(target, protectedPaths)) {
    throw new Error("Цель — папка сбора, её трогать нельзя.");
  }

  const manifestPath = apply ? (manifestArg ?? defaultManifestPath()) : null;
  const accumulated: TransferManifest = { entryIds: [], linkIds: [], pageUrls: [] };
  console.log(`Цель: ${targetLabel(target)}`);
  if (!apply) console.log("Пробный запуск: изменения не записываются.");

  let sourceDb: Database | undefined;
  let targetDb: Database | undefined;
  try {
    targetDb = await openTargetDatabase(target);
    sourceDb = await openDatabase(sourcePath);
    const before = await countPublishedBooks(targetDb);
    const report = await transferBooks(sourceDb, targetDb, {
      dryRun: !apply,
      onBatch:
        manifestPath === null
          ? undefined
          : async (inserted) => {
              accumulated.entryIds.push(...inserted.entryIds);
              accumulated.linkIds.push(...inserted.linkIds);
              accumulated.pageUrls.push(...inserted.pageUrls);
              await writeManifest(manifestPath, accumulated);
            },
    });
    const after = await countPublishedBooks(targetDb);
    if (manifestPath !== null) await writeManifest(manifestPath, accumulated);
    console.log(`Новых книг: ${report.newBooks}`);
    console.log(`Ссылок, добавленных к существующим книгам: ${report.addedLinks}`);
    console.log(`Всего новых ссылок: ${report.newLinks}`);
    console.log(`Новых страниц: ${report.newPages}`);
    console.log(`Опубликованных книг и пьес в цели: было ${before}, стало ${after}`);
    if (manifestPath !== null) console.log(`Манифест: ${manifestPath}`);
  } finally {
    const closing: Promise<void>[] = [];
    if (sourceDb) closing.push(closeDatabase(sourceDb));
    if (targetDb) closing.push(closeDatabase(targetDb));
    await Promise.allSettled(closing);
  }
}

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const args = process.argv.slice(2);
  let from: string | null = null;
  let undo: string | null = null;
  let manifest: string | null = null;
  let apply = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--apply") {
      apply = true;
      continue;
    }
    if (arg === "--from" || arg.startsWith("--from=")) {
      const value = arg === "--from" ? (args[++i] ?? "") : arg.slice("--from=".length);
      if (value === "" || value.startsWith("--") || from !== null) {
        console.error("Неверный аргумент --from.");
        console.error(USAGE);
        process.exitCode = 1;
        return;
      }
      from = value;
      continue;
    }
    if (arg === "--manifest" || arg.startsWith("--manifest=")) {
      const value = arg === "--manifest" ? (args[++i] ?? "") : arg.slice("--manifest=".length);
      if (value === "" || value.startsWith("--") || manifest !== null) {
        console.error("Неверный аргумент --manifest.");
        console.error(USAGE);
        process.exitCode = 1;
        return;
      }
      manifest = value;
      continue;
    }
    if (arg === "--undo" || arg.startsWith("--undo=")) {
      const value = arg === "--undo" ? (args[++i] ?? "") : arg.slice("--undo=".length);
      if (value === "" || value.startsWith("--") || undo !== null) {
        console.error("Неверный аргумент --undo.");
        console.error(USAGE);
        process.exitCode = 1;
        return;
      }
      undo = value;
      continue;
    }
    console.error(`Неизвестный аргумент: ${cleanText(arg)}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  if (undo !== null) {
    if (from !== null || manifest !== null) {
      console.error("Флаги --from и --manifest не используются с --undo.");
      console.error(USAGE);
      process.exitCode = 1;
      return;
    }
    await runUndo(undo, apply);
    return;
  }
  if (from === null) {
    console.error("Укажите папку источника: --from <папка>.");
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (manifest !== null && !apply) {
    console.error("Флаг --manifest используется только с --apply.");
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  await runTransfer(from, apply, manifest);
}

function safeError(error: unknown): string {
  let line = errorLine(error);
  const target = databaseTarget();
  if (target !== "") {
    const replacement = targetLabel(target);
    line = line.split(target).join(replacement);
  }
  return line.replace(/postgres(?:ql)?:\/\/\S+/gi, "сервер");
}

main().catch((error) => {
  console.error(safeError(error));
  process.exitCode = 1;
});
