import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Database } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import type { Activity, HomeEntry, Kind, Sitting } from "@/home/types";

export const homeEntryColumns = {
  id: entries.id,
  slug: entries.slug,
  title: entries.title,
  author: entries.author,
  note: entries.note,
  kind: entries.kind,
  topic: topics.name,
  activities: entries.activities,
  sitting: entries.sitting,
  addedOn: entries.addedOn,
  cover: entries.cover,
  coverWidth: entries.coverWidth,
  coverHeight: entries.coverHeight,
  color: entries.color,
};

export interface HomeEntryRow {
  id: number;
  slug: string;
  title: string;
  author: string;
  note: string | null;
  kind: Kind;
  topic: string;
  activities: Activity[];
  sitting: Sitting | null;
  addedOn: string | null;
  cover: string | null;
  coverWidth: number | null;
  coverHeight: number | null;
  color: string | null;
}

export interface MainLinkRow {
  entryId: number;
  url: string;
  source: string;
  access: (typeof links.$inferSelect)["access"];
  isSearch: boolean;
  durationMinutes: number | null;
}

const mainLinkColumns = {
  entryId: links.entryId,
  url: links.url,
  source: sources.name,
  access: links.access,
  isSearch: links.isSearch,
  durationMinutes: links.durationMinutes,
};

export function toCover(
  cover: string | null,
  width: number | null,
  height: number | null,
): HomeEntry["cover"] {
  if (cover === null || width === null || height === null) return null;
  return { src: `/covers/${cover}.webp`, width, height };
}

export async function mainLinksByEntry(
  db: Database,
  entryIds: number[],
): Promise<Map<number, MainLinkRow>> {
  const mainLinks = new Map<number, MainLinkRow>();
  if (entryIds.length === 0) return mainLinks;

  const linkRows = await db
    .select(mainLinkColumns)
    .from(links)
    .innerJoin(sources, eq(links.sourceId, sources.id))
    .where(and(isNull(links.hiddenAt), inArray(links.entryId, entryIds)))
    .orderBy(asc(links.entryId), asc(links.position), asc(links.id));

  for (const link of linkRows) {
    if (!mainLinks.has(link.entryId)) mainLinks.set(link.entryId, link);
  }
  return mainLinks;
}

export function toHomeEntries(
  rows: HomeEntryRow[],
  mainLinks: Map<number, MainLinkRow>,
): HomeEntry[] {
  const result: HomeEntry[] = [];
  for (const row of rows) {
    const link = mainLinks.get(row.id);
    if (link === undefined) continue;
    result.push({
      id: row.id,
      slug: row.slug,
      title: row.title,
      author: row.author,
      note: row.note,
      kind: row.kind,
      topic: row.topic,
      activities: row.activities,
      sitting: row.sitting,
      addedOn: row.addedOn,
      cover: toCover(row.cover, row.coverWidth, row.coverHeight),
      color: row.color,
      link: {
        url: link.url,
        source: link.source,
        paid: link.access === "paid",
        isSearch: link.isSearch,
        durationMinutes: link.durationMinutes,
      },
    });
  }
  return result;
}

/** Every published record with a link to show. */
export async function publishedEntries(db: Database): Promise<HomeEntry[]> {
  const rows = await db
    .select(homeEntryColumns)
    .from(entries)
    .innerJoin(topics, eq(entries.topicId, topics.id))
    .where(eq(entries.status, "published"))
    .orderBy(asc(entries.id));

  if (rows.length === 0) return [];

  const mainLinks = await mainLinksByEntry(
    db,
    rows.map((row) => row.id),
  );
  return toHomeEntries(rows, mainLinks);
}

/** Collected books carry no activities: the home page is the owner's own picks. */
export async function homeEntries(db: Database): Promise<HomeEntry[]> {
  const all = await publishedEntries(db);
  return all.filter((entry) => entry.activities.length > 0);
}
