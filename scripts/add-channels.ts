import { readFile } from "node:fs/promises";
import { addShows } from "@/catalog/shows";
import { closeDatabase, databaseTarget, openTargetDatabase } from "@/db/client";
import { asListed, type Channel } from "@/youtube/listed";

const FILE = "data/youtube-channels.json";

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const channels = JSON.parse(await readFile(FILE, "utf8")) as Channel[];
  const db = await openTargetDatabase(databaseTarget());
  try {
    const result = await addShows(db, asListed(channels));
    console.log(`Каналов добавлено: ${result.added}.`);
    for (const title of result.skipped) console.log(`Пропущен, адрес уже занят: ${title}`);
  } finally {
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
