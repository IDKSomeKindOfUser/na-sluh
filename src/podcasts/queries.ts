/** What the site shows from the collected episodes. */

import type { Database } from "../db/client";

/** How many fresh episodes the page of a podcast lists. */
export const LATEST_LIMIT = 5;

export interface Episode {
  id: number;
  title: string;
  publishedAt: Date | null;
  durationSeconds: number | null;
  url: string;
}

/** Published episodes of one show, newest first, episodes without a date last. */
export function latestEpisodes(
  _db: Database,
  _slug: string,
  _limit: number = LATEST_LIMIT,
): Promise<Episode[]> {
  throw new Error("not implemented");
}
