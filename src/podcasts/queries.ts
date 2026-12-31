/** What the site shows from the collected episodes. */

import { and, desc, eq, sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { entries, episodes } from "../db/schema";

/** How many fresh episodes the page of a podcast lists. */
export const LATEST_LIMIT = 5;

export interface Episode {
  id: number;
  title: string;
  publishedAt: Date | null;
  durationSeconds: number | null;
  url: string;
  /** The audio file the feed gives for listening, when there is one. */
  audioUrl?: string;
}

/** Published episodes of one show, newest first, episodes without a date last. */
export async function latestEpisodes(
  db: Database,
  slug: string,
  limit: number = LATEST_LIMIT,
): Promise<Episode[]> {
  // A null byte cannot reach Postgres: such an address simply has no episodes.
  if (slug.includes("\0")) return [];
  const rows = await db
    .select({
      id: episodes.id,
      title: episodes.title,
      publishedAt: episodes.publishedAt,
      durationSeconds: episodes.durationSeconds,
      url: episodes.url,
      audioUrl: episodes.audioUrl,
    })
    .from(episodes)
    .innerJoin(entries, eq(episodes.entryId, entries.id))
    .where(and(eq(entries.slug, slug), eq(episodes.status, "published")))
    .orderBy(sql`${episodes.publishedAt} desc nulls last`, desc(episodes.id))
    .limit(limit);
  return rows.map(({ audioUrl, ...row }) => (audioUrl === null ? row : { ...row, audioUrl }));
}
