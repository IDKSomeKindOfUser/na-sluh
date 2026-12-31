/** Chapters of one catalogue book, as collected from LibriVox. */

import { and, asc, eq, isNull } from "drizzle-orm";
import type { Database } from "../db/client";
import { entries, episodes, links } from "../db/schema";

export interface LibrivoxChapterRow {
  id: number;
  title: string;
  audioUrl: string | null;
  durationSeconds: number | null;
  pageUrl: string;
}

export interface LibrivoxChapters {
  narrator: string | null;
  chapters: LibrivoxChapterRow[];
}

function chapterNumber(key: string): number {
  const match = /:(\d+)$/.exec(key);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : Number.MAX_SAFE_INTEGER;
}

/**
 * Chapters and narrator of the first visible LibriVox link of a published book.
 * Null when the book is not published, has no visible LibriVox link or no chapters.
 */
export async function librivoxChapters(
  db: Database,
  slug: string,
): Promise<LibrivoxChapters | null> {
  if (slug.includes("\0")) return null;
  const [entry] = await db
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.slug, slug), eq(entries.status, "published")))
    .limit(1);
  if (!entry) return null;

  const [main] = await db
    .select({ url: links.url, narrator: links.narrator })
    .from(links)
    .where(and(eq(links.entryId, entry.id), eq(links.sourceId, "librivox"), isNull(links.hiddenAt)))
    .orderBy(asc(links.position), asc(links.id))
    .limit(1);
  if (!main) return null;

  const rows = await db
    .select({
      id: episodes.id,
      key: episodes.key,
      title: episodes.title,
      audioUrl: episodes.audioUrl,
      durationSeconds: episodes.durationSeconds,
      url: episodes.url,
    })
    .from(episodes)
    .where(
      and(
        eq(episodes.entryId, entry.id),
        eq(episodes.status, "published"),
        eq(episodes.url, main.url),
      ),
    );
  if (rows.length === 0) return null;

  rows.sort((a, b) => chapterNumber(a.key) - chapterNumber(b.key) || a.key.localeCompare(b.key));
  return {
    narrator: main.narrator,
    chapters: rows.map((row) => ({
      id: row.id,
      title: row.title,
      audioUrl: row.audioUrl,
      durationSeconds: row.durationSeconds,
      pageUrl: row.url,
    })),
  };
}
