/** Downloads one feed with limits, so a strange server cannot hang or flood the run. */

export const FEED_TIMEOUT_MS = 30_000;
export const FEED_MAX_BYTES = 15 * 1024 * 1024;

/**
 * Only https, also after redirects. Throws on a status other than 2xx, on an answer
 * longer than FEED_MAX_BYTES and after FEED_TIMEOUT_MS.
 */
export function fetchFeed(_url: string, _fetcher: typeof fetch = fetch): Promise<string> {
  throw new Error("not implemented");
}
