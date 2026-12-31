/** One run of the collector over the feeds of the catalogue's podcasts. */

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "../db/client";
import { entries, episodes } from "../db/schema";
import { parseFeed } from "./feed";
import { type KnownEpisode, planSave } from "./plan";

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

const MAX_ERROR_LENGTH = 200;

/**
 * One short line: the message goes to a public log. A database error of Drizzle carries
 * the whole query with titles from the feed, so only its cause is kept.
 */
function errorMessage(error: unknown): string {
  const source =
    error instanceof Error && "params" in error ? (error.cause ?? "Ошибка базы данных") : error;
  const message = source instanceof Error ? source.message : String(source);
  const line = message.replace(/[\p{Cc}\s]+/gu, " ").trim();
  return line.slice(0, MAX_ERROR_LENGTH) || "Неизвестная ошибка";
}

function tempKeyPrefix(keys: Iterable<string>): string {
  const used = [...keys];
  for (;;) {
    const candidate = `__collect_tmp_${randomUUID()}_`;
    if (!used.some((key) => key.startsWith(candidate))) return candidate;
  }
}

async function collectOne(
  db: Database,
  feed: PodcastFeed,
  fetchFeed: FetchFeed,
  now: Date,
): Promise<FeedReport> {
  try {
    const [entry] = await db
      .select({ id: entries.id, kind: entries.kind })
      .from(entries)
      .where(eq(entries.slug, feed.slug))
      .limit(1);
    if (!entry) return { slug: feed.slug, error: `Запись «${feed.slug}» не найдена` };
    if (entry.kind !== "podcast") {
      return { slug: feed.slug, error: `Запись «${feed.slug}» не является подкастом` };
    }

    const xml = await fetchFeed(feed.url);
    const parsed = parseFeed(xml);
    const known: KnownEpisode[] = await db
      .select({
        id: episodes.id,
        key: episodes.key,
        title: episodes.title,
        publishedAt: episodes.publishedAt,
        durationSeconds: episodes.durationSeconds,
        url: episodes.url,
        audioUrl: episodes.audioUrl,
      })
      .from(episodes)
      .where(eq(episodes.entryId, entry.id));
    const plan = planSave(known, parsed.items, now);

    await db.transaction(async (tx) => {
      // Free old keys first so updated episodes can swap keys inside one batch.
      if (plan.update.length > 0) {
        const prefix = tempKeyPrefix([
          ...known.map((episode) => episode.key),
          ...parsed.items.map((item) => item.key),
        ]);
        for (const [index, episode] of plan.update.entries()) {
          await tx
            .update(episodes)
            .set({ key: `${prefix}${index}` })
            .where(eq(episodes.id, episode.id));
        }
      }
      if (plan.insert.length > 0) {
        await tx.insert(episodes).values(
          plan.insert.map((item) => ({
            entryId: entry.id,
            key: item.key,
            title: item.title,
            publishedAt: item.publishedAt,
            durationSeconds: item.durationSeconds,
            url: item.url,
            audioUrl: item.audioUrl ?? null,
            status: item.status,
            reason: item.reason,
          })),
        );
      }
      for (const episode of plan.update) {
        await tx
          .update(episodes)
          .set({
            key: episode.key,
            title: episode.title,
            publishedAt: episode.publishedAt,
            durationSeconds: episode.durationSeconds,
            url: episode.url,
            audioUrl: episode.audioUrl ?? null,
          })
          .where(eq(episodes.id, episode.id));
      }
    });

    let added = 0;
    let review = 0;
    for (const item of plan.insert) {
      if (item.status === "published") added++;
      else review++;
    }
    return {
      slug: feed.slug,
      added,
      review,
      updated: plan.update.length,
      skipped: parsed.skipped,
    };
  } catch (error) {
    return { slug: feed.slug, error: errorMessage(error) };
  }
}

/** A failed feed is reported and does not stop the others. */
export async function collectFeeds(
  db: Database,
  feeds: PodcastFeed[],
  fetchFeed: FetchFeed,
  now: Date,
): Promise<FeedReport[]> {
  const reports: FeedReport[] = [];
  for (const feed of feeds) {
    reports.push(await collectOne(db, feed, fetchFeed, now));
  }
  return reports;
}
