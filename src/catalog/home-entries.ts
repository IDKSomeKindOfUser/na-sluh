import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Database } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import type { HomeEntry } from "@/home/types";

export async function homeEntries(db: Database): Promise<HomeEntry[]> {
  const rows = await db
    .select({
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
    })
    .from(entries)
    .innerJoin(topics, eq(entries.topicId, topics.id))
    .where(eq(entries.status, "published"))
    .orderBy(asc(entries.id));

  if (rows.length === 0) return [];

  const linkRows = await db
    .select({
      entryId: links.entryId,
      url: links.url,
      source: sources.name,
      access: links.access,
      isSearch: links.isSearch,
      durationMinutes: links.durationMinutes,
    })
    .from(links)
    .innerJoin(sources, eq(links.sourceId, sources.id))
    .where(
      and(
        isNull(links.hiddenAt),
        inArray(
          links.entryId,
          rows.map((row) => row.id),
        ),
      ),
    )
    .orderBy(asc(links.entryId), asc(links.position), asc(links.id));

  const mainLinks = new Map<number, (typeof linkRows)[number]>();
  for (const link of linkRows) {
    if (!mainLinks.has(link.entryId)) mainLinks.set(link.entryId, link);
  }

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
      cover:
        row.cover !== null && row.coverWidth !== null && row.coverHeight !== null
          ? { src: `/covers/${row.cover}.webp`, width: row.coverWidth, height: row.coverHeight }
          : null,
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
