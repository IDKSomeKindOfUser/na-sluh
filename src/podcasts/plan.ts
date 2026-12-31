/** Decides what one run of the collector writes for one show. Pure: no database. */

import { type FeedItem, normalizeTitle } from "./feed";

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
  audioUrl?: string | null;
}

export type NewEpisode = FeedItem &
  ({ status: "published"; reason: null } | { status: "review"; reason: ReviewReason });

export interface SavePlan {
  insert: NewEpisode[];
  /** Known episodes the feed changed. The status is never here: the owner's decision stays. */
  update: KnownEpisode[];
}

const DAY_MS = 86_400_000;
const SHORT_SECONDS = 300;
const TRAILER_STEMS = ["трейлер", "тизер", "анонс"] as const;
const RUSSIAN_NOUN_ENDINGS = new Set(["", "а", "у", "ом", "е", "ы", "ов", "ам", "ами", "ах"]);

function utcDay(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

function sameDate(a: Date | null, b: Date | null): boolean {
  if (a === null || b === null) return a === b;
  return a.getTime() === b.getTime();
}

function compareNewestFirst(a: FeedItem, b: FeedItem): number {
  if (a.publishedAt === null && b.publishedAt === null) return 0;
  if (a.publishedAt === null) return 1;
  if (b.publishedAt === null) return -1;
  return b.publishedAt.getTime() - a.publishedAt.getTime();
}

function hasTrailerWord(title: string): boolean {
  const words = title.toLowerCase().match(/\p{L}+/gu) ?? [];
  return words.some((word) => {
    if (word === "trailer" || word === "teaser") return true;
    return TRAILER_STEMS.some(
      (stem) => word.startsWith(stem) && RUSSIAN_NOUN_ENDINGS.has(word.slice(stem.length)),
    );
  });
}

/** The reason that the episode alone shows. "repeat" needs its neighbours and is found by planSave. */
export function reviewReason(item: FeedItem, now: Date): Exclude<ReviewReason, "repeat"> | null {
  if (item.publishedAt === null) return "no_date";
  if (item.publishedAt.getTime() - now.getTime() > DAY_MS) return "future_date";
  if (item.episodeType === "trailer" || hasTrailerWord(item.title)) return "trailer";
  if (item.durationSeconds !== null && item.durationSeconds < SHORT_SECONDS) return "short";
  return null;
}

function isChanged(known: KnownEpisode, merged: KnownEpisode): boolean {
  return (
    known.key !== merged.key ||
    known.title !== merged.title ||
    !sameDate(known.publishedAt, merged.publishedAt) ||
    known.durationSeconds !== merged.durationSeconds ||
    known.url !== merged.url ||
    (known.audioUrl ?? null) !== (merged.audioUrl ?? null)
  );
}

function groupKey(title: string, duration: number): string {
  return `${normalizeTitle(title)}\u0000${duration}`;
}

interface NewGroupEntry {
  index: number;
  timestamp: number;
  day: number;
}

export function planSave(known: KnownEpisode[], items: FeedItem[], now: Date): SavePlan {
  const selected = [...items].sort(compareNewestFirst).slice(0, EPISODE_LIMIT);
  const matches: (KnownEpisode | undefined)[] = selected.map(() => undefined);
  const claimed = new Set<number>();

  const passes: ((item: FeedItem, episode: KnownEpisode) => boolean)[] = [
    (item, episode) => item.key === episode.key,
    (item, episode) => item.url === episode.url,
    (item, episode) =>
      item.publishedAt !== null &&
      episode.publishedAt !== null &&
      utcDay(item.publishedAt) === utcDay(episode.publishedAt) &&
      normalizeTitle(item.title) === normalizeTitle(episode.title),
  ];

  for (const matchesPass of passes) {
    for (let i = 0; i < selected.length; i++) {
      if (matches[i]) continue;
      const item = selected[i];
      if (!item) continue;
      for (let k = 0; k < known.length; k++) {
        if (claimed.has(k)) continue;
        const episode = known[k];
        if (!episode) continue;
        if (matchesPass(item, episode)) {
          claimed.add(k);
          matches[i] = episode;
          break;
        }
      }
    }
  }

  const decisions: (NewEpisode | null)[] = selected.map(() => null);
  const update: KnownEpisode[] = [];
  const pending: number[] = [];

  for (let i = 0; i < selected.length; i++) {
    const item = selected[i];
    if (!item) continue;
    const episode = matches[i];
    if (episode) {
      const merged: KnownEpisode = {
        id: episode.id,
        key: item.key,
        title: item.title,
        publishedAt: item.publishedAt ?? episode.publishedAt,
        durationSeconds: item.durationSeconds ?? episode.durationSeconds,
        url: item.url,
        audioUrl: item.audioUrl,
      };
      if (isChanged(episode, merged)) update.push(merged);
      continue;
    }
    const reason = reviewReason(item, now);
    if (reason === null) {
      pending.push(i);
    } else {
      decisions[i] = { ...item, status: "review", reason };
    }
  }

  const knownDays = new Map<string, Set<number>>();
  // Old and new titles of known episodes: the feed may have renamed one in this very run.
  for (const episode of [...known, ...update]) {
    if (episode.durationSeconds === null || episode.publishedAt === null) continue;
    const key = groupKey(episode.title, episode.durationSeconds);
    const days = knownDays.get(key) ?? new Set<number>();
    days.add(utcDay(episode.publishedAt));
    knownDays.set(key, days);
  }

  const newGroups = new Map<string, NewGroupEntry[]>();
  for (let i = 0; i < selected.length; i++) {
    const item = selected[i];
    if (!item || matches[i]) continue;
    if (item.durationSeconds === null || item.publishedAt === null) continue;
    const key = groupKey(item.title, item.durationSeconds);
    const group = newGroups.get(key) ?? [];
    group.push({
      index: i,
      timestamp: item.publishedAt.getTime(),
      day: utcDay(item.publishedAt),
    });
    newGroups.set(key, group);
  }

  for (const index of pending) {
    const item = selected[index];
    if (!item) continue;
    let repeat = false;
    if (item.durationSeconds !== null && item.publishedAt !== null) {
      const key = groupKey(item.title, item.durationSeconds);
      const day = utcDay(item.publishedAt);
      const days = knownDays.get(key);
      if (days && [...days].some((knownDay) => knownDay !== day)) repeat = true;

      if (!repeat) {
        const group = newGroups.get(key) ?? [];
        let earliest = group[0];
        for (const entry of group) {
          if (!earliest || entry.timestamp < earliest.timestamp) earliest = entry;
        }
        const anotherDay = group.some((entry) => entry.index !== index && entry.day !== day);
        if (anotherDay && earliest !== undefined && earliest.index !== index) repeat = true;
      }
    }
    decisions[index] = repeat
      ? { ...item, status: "review", reason: "repeat" }
      : { ...item, status: "published", reason: null };
  }

  const insert = decisions.filter((item): item is NewEpisode => item !== null);
  return { insert, update };
}
