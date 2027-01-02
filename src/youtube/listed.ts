import type { ListedShow } from "@/catalog/shows";

/** A channel from data/youtube-channels.json: one entry and one link to the channel. */
export type Channel = Omit<ListedShow, "source" | "kind">;

const SOURCE = { id: "youtube", name: "YouTube", host: "www.youtube.com" };

export function asListed(channels: Channel[]): ListedShow[] {
  return channels.map((channel) => ({ ...channel, kind: "youtube", source: SOURCE }));
}
