import { mkdir, readFile } from "node:fs/promises";
import type { AddedLinks } from "@/catalog/added-links";
import { addLinks } from "@/catalog/added-links";
import type { CoverFacts, LegacyData, LegacyItem, LinkFacts } from "@/catalog/legacy";
import { importLegacy } from "@/catalog/legacy";
import type { PodcastShow } from "@/catalog/shows";
import { addShows } from "@/catalog/shows";
import { closeDatabase, databaseTarget, isServerAddress, openTargetDatabase } from "@/db/client";

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8")) as T;
}

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const target = databaseTarget();
  if (!isServerAddress(target)) await mkdir(".data", { recursive: true });
  const data: LegacyData = {
    items: await readJson<LegacyItem[]>("data/legacy-items.json"),
    covers: await readJson<Record<string, CoverFacts>>("data/covers.json"),
    linkFacts: await readJson<Record<string, LinkFacts>>("data/link-facts.json"),
  };
  const addedLinks = await readJson<AddedLinks>("data/added-links.json");
  const shows = await readJson<PodcastShow[]>("data/podcast-shows.json");
  const db = await openTargetDatabase(target, { migrate: true });
  try {
    const result = await importLegacy(db, data);
    console.log(`Imported: ${result.entries} entries, ${result.links} links`);
    const { added } = await addLinks(db, addedLinks);
    console.log(`New places to listen: ${added}`);
    const showsResult = await addShows(db, shows);
    console.log(`New shows: ${showsResult.added}, skipped: ${showsResult.skipped.length}`);
  } finally {
    await closeDatabase(db);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
