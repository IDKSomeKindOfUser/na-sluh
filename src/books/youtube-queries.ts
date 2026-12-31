import { and, asc, eq, isNull } from "drizzle-orm";
import type { Database } from "../db/client";
import { entries, episodes, links } from "../db/schema";

export interface YoutubeRecording {
  /** The id of the episode: the player saves positions under it. */
  id: number;
  videoId: string;
  watchUrl: string;
  narrator: string | null;
  durationSeconds: number | null;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** The YouTube recording of a published book that has no LibriVox recording. */
export async function youtubeRecording(
  db: Database,
  slug: string,
): Promise<YoutubeRecording | null> {
  if (slug.includes("\0")) return null;
  const [entry] = await db
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.slug, slug), eq(entries.status, "published")))
    .limit(1);
  if (!entry) return null;

  const [librivox] = await db
    .select({ id: links.id })
    .from(links)
    .where(and(eq(links.entryId, entry.id), eq(links.sourceId, "librivox"), isNull(links.hiddenAt)))
    .limit(1);
  if (librivox) return null;

  const [main] = await db
    .select({ url: links.url, narrator: links.narrator })
    .from(links)
    .where(and(eq(links.entryId, entry.id), eq(links.sourceId, "youtube"), isNull(links.hiddenAt)))
    .orderBy(asc(links.position), asc(links.id))
    .limit(1);
  if (!main) return null;

  const rows = await db
    .select({
      id: episodes.id,
      key: episodes.key,
      durationSeconds: episodes.durationSeconds,
    })
    .from(episodes)
    .where(
      and(
        eq(episodes.entryId, entry.id),
        eq(episodes.status, "published"),
        eq(episodes.url, main.url),
      ),
    )
    .orderBy(asc(episodes.id));
  const episode = rows.find((row) => VIDEO_ID.test(row.key));
  if (!episode) return null;

  return {
    id: episode.id,
    videoId: episode.key,
    watchUrl: main.url,
    narrator: main.narrator,
    durationSeconds: episode.durationSeconds,
  };
}
