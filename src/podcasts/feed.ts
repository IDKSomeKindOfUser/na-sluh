/** Reads one podcast RSS feed. Pure: the caller downloads the text. */

export type EpisodeType = "full" | "trailer" | "bonus";

export interface FeedItem {
  /** Identity of the episode inside its show: the guid, otherwise the address. */
  key: string;
  title: string;
  publishedAt: Date | null;
  durationSeconds: number | null;
  /** The https page of the episode, otherwise the https address of its audio file. */
  url: string;
  episodeType: EpisodeType;
}

export interface ParsedFeed {
  /** Newest first, items without a date last. */
  items: FeedItem[];
  /** Items left out: no title or no https address. Duplicates are not counted here. */
  skipped: number;
}

/** The whole feed cannot be read. */
export class FeedError extends Error {
  override name = "FeedError";
}

export function parseFeed(_xml: string): ParsedFeed {
  throw new Error("not implemented");
}

/** Seconds from "2121", "83:49" or "1:54:33". Null for anything else and for zero. */
export function parseDuration(_value: string): number | null {
  throw new Error("not implemented");
}

/** A title for comparing: case, "ё", punctuation and spacing do not matter. */
export function normalizeTitle(_title: string): string {
  throw new Error("not implemented");
}
