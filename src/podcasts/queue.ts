/** The episodes that wait for the owner. There is no web page for them, only `npm run queue`. */

import type { Database } from "../db/client";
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

/** Newest first, episodes without a date last. */
export function reviewQueue(_db: Database): Promise<QueuedEpisode[]> {
  throw new Error("not implemented");
}

/** Publishes or hides any episode. False when there is no episode with this number. */
export function decideEpisode(
  _db: Database,
  _id: number,
  _status: "published" | "rejected",
): Promise<boolean> {
  throw new Error("not implemented");
}
