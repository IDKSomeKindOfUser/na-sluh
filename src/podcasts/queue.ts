/** The episodes that wait for the owner. There is no web page for them, only `npm run queue`. */

import { desc, eq, sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { entries, episodes } from "../db/schema";
import type { ReviewReason } from "./plan";

export interface QueuedEpisode {
  id: number;
  /** The title of the show. */
  show: string;
  title: string;
  publishedAt: Date | null;
  durationSeconds: number | null;
  url: string;
  reason: ReviewReason | null;
}

const MAX_INTEGER = 2_147_483_647;

/** Newest first, episodes without a date last. */
export function reviewQueue(db: Database): Promise<QueuedEpisode[]> {
  return db
    .select({
      id: episodes.id,
      show: entries.title,
      title: episodes.title,
      publishedAt: episodes.publishedAt,
      durationSeconds: episodes.durationSeconds,
      url: episodes.url,
      reason: episodes.reason,
    })
    .from(episodes)
    .innerJoin(entries, eq(episodes.entryId, entries.id))
    .where(eq(episodes.status, "review"))
    .orderBy(sql`${episodes.publishedAt} desc nulls last`, desc(episodes.id));
}

/** Publishes or hides any episode. False when there is no episode with this number. */
export async function decideEpisode(
  db: Database,
  id: number,
  status: "published" | "rejected",
): Promise<boolean> {
  if (!Number.isInteger(id) || id <= 0 || id > MAX_INTEGER) return false;
  const rows = await db
    .update(episodes)
    .set({ status })
    .where(eq(episodes.id, id))
    .returning({ id: episodes.id });
  return rows.length > 0;
}
