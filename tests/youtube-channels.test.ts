import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { type LegacyData, prepareLegacy } from "@/catalog/legacy";
import { addShows } from "@/catalog/shows";
import { closeDatabase, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import { channelRef } from "@/youtube/channel";
import { asListed, type Channel } from "@/youtube/listed";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import shows from "../data/podcast-shows.json";
import channels from "../data/youtube-channels.json";

const CHANNELS = channels as Channel[];
const OLD = prepareLegacy({ items: legacy, covers, linkFacts } as unknown as LegacyData);

test("каналы: слаги и ссылки не повторяются и не занимают чужие", () => {
  const taken = new Set([...OLD.map(({ entry }) => entry.slug), ...shows.map((show) => show.slug)]);
  expect(new Set(CHANNELS.map((channel) => channel.slug)).size).toBe(CHANNELS.length);
  expect(new Set(CHANNELS.map((channel) => channel.link)).size).toBe(CHANNELS.length);
  expect(CHANNELS.filter((channel) => taken.has(channel.slug))).toEqual([]);
});

test("каналы: по каждой ссылке сайт узнаёт канал", () => {
  expect(CHANNELS.filter((channel) => channelRef(channel.link) === null)).toEqual([]);
});

test("каналы добавляются как записи YouTube, повторный запуск ничего не меняет", async () => {
  const db = await openDatabase();
  try {
    const ids = [...new Set(CHANNELS.map((channel) => channel.topicId))];
    await db.insert(topics).values(ids.map((id, position) => ({ id, name: id, position })));
    const listed = asListed(CHANNELS);
    expect(await addShows(db, listed)).toEqual({ added: CHANNELS.length, skipped: [] });
    expect(await addShows(db, listed)).toEqual({ added: 0, skipped: [] });

    const rows = await db.select().from(entries);
    expect(rows.every((row) => row.kind === "youtube" && row.status === "published")).toBe(true);
    const [source] = await db.select().from(sources).where(eq(sources.id, "youtube"));
    expect(source?.host).toBe("www.youtube.com");
    const linkRows = await db.select().from(links);
    expect(linkRows).toHaveLength(CHANNELS.length);
    expect(linkRows.every((row) => row.basis === "author" && row.sourceId === "youtube")).toBe(
      true,
    );
  } finally {
    await closeDatabase(db);
  }
}, 60000);
