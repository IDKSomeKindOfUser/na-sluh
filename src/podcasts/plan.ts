/** Decides what one run of the collector writes for one show. Pure: no database. */

import type { FeedItem } from "./feed";

/** Why an episode waits for the owner instead of appearing on the site. */
export type ReviewReason = "no_date" | "future_date" | "trailer" | "short" | "repeat";

/** How many of the newest episodes of a feed one run looks at. */
export const EPISODE_LIMIT = 30;

export interface KnownEpisode {
  id: number;
  key: string;
  title: string;
  publishedAt: Date | null;
  durationSeconds: number | null;
  url: string;
}

export type NewEpisode = FeedItem &
  ({ status: "published"; reason: null } | { status: "review"; reason: ReviewReason });

export interface SavePlan {
  insert: NewEpisode[];
  /** Known episodes the feed changed. The status is never here: the owner's decision stays. */
  update: KnownEpisode[];
}

/** The reason that the episode alone shows. "repeat" needs its neighbours and is found by planSave. */
export function reviewReason(_item: FeedItem, _now: Date): Exclude<ReviewReason, "repeat"> | null {
  throw new Error("not implemented");
}

export function planSave(_known: KnownEpisode[], _items: FeedItem[], _now: Date): SavePlan {
  throw new Error("not implemented");
}
