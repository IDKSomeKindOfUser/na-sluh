/** One run of the collector over the feeds of the catalogue's podcasts. */

import type { Database } from "../db/client";

export interface PodcastFeed {
  /** The address of the show's entry in the catalogue. */
  slug: string;
  url: string;
}

/** Downloads a feed. It throws when the feed cannot be read. */
export type FetchFeed = (url: string) => Promise<string>;

export type FeedReport =
  | {
      slug: string;
      /** New episodes that went straight to the site. */
      added: number;
      /** New episodes that wait for the owner. */
      review: number;
      updated: number;
      /** Items of the feed without a title or an https address. */
      skipped: number;
    }
  | { slug: string; error: string };

/** A failed feed is reported and does not stop the others. */
export function collectFeeds(
  _db: Database,
  _feeds: PodcastFeed[],
  _fetchFeed: FetchFeed,
  _now: Date,
): Promise<FeedReport[]> {
  throw new Error("not implemented");
}
