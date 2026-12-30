/** Downloads from akniga and from nowhere else. */

import { fetchFeed } from "../podcasts/fetch";

const HOST = "akniga.org";
const USER_AGENT = "na-sluh-collector/1.0 (+https://na-sluh.vercel.app)";

/** A redirect to another site is refused: its data would pass for akniga's. */
export function fetchAknigaPage(url: string, fetcher: typeof fetch = fetch): Promise<string> {
  return fetchFeed(url, async (input, init) => {
    const target = new URL(String(input));
    if (target.hostname !== HOST) throw new Error(`Переадресация с akniga на ${target.hostname}`);
    const headers = new Headers(init?.headers);
    headers.set("user-agent", USER_AGENT);
    return fetcher(input, { ...init, headers });
  });
}
