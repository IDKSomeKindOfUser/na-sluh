/** One run of the YouTube audiobook collector over the books listed in data/youtube-books.json. */

import { and, eq } from "drizzle-orm";
import type { Database } from "../db/client";
import { entries, episodes, links, sources } from "../db/schema";
import { chooseSlug, errorLine, splitAuthors } from "./collect";
import { workKey } from "./match";

export interface YoutubeListed {
  videoId: string;
  title: string;
  author: string;
  topic: string;
  narrator?: string;
}

export interface YoutubeReport {
  /** New books added to the catalogue. */
  added: number;
  /** New links of books the catalogue already had. */
  linked: number;
  /** Existing visible YouTube links refreshed from the API. */
  updated: number;
  /** Visible links hidden because the video is no longer available. */
  hidden: number;
  /** Rejected books and hidden or foreign links. */
  skipped: number;
  /** One short line per book or batch that could not be read or saved. */
  errors: string[];
}

type FetchJson = (url: string) => Promise<unknown>;

const SOURCE = { id: "youtube", name: "YouTube", host: "youtube.com" } as const;
const API_URL = "https://www.googleapis.com/youtube/v3/videos";
const WATCH_URL = "https://www.youtube.com/watch?v=";
const BATCH_SIZE = 50;
const HOUR_MINUTES = 60;
const MIN_DURATION_SECONDS = 180;
const MAX_ERROR_LENGTH = 200;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

type EntryStatus = "published" | "review" | "rejected";
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

interface CatalogueBook {
  id: number;
  status: EntryStatus;
  title: string;
  author: string;
  authors: string[];
  slug: string;
}

interface LinkState {
  id: number;
  entryId: number;
  sourceId: string;
  url: string;
  narrator: string | null;
  durationMinutes: number | null;
  position: number;
  hiddenAt: Date | null;
}

interface CatalogueState {
  books: Map<string, CatalogueBook>;
  slugs: Set<string>;
  links: Map<string, LinkState>;
  maxPosition: Map<number, number>;
}

interface ValidListed {
  videoId: string;
  title: string;
  author: string;
  topic: string;
  narrator: string | null;
}

type VideoState =
  | { ok: true; durationSeconds: number; durationMinutes: number }
  | { ok: false; reason: string; malformed: boolean };

function emptyReport(): YoutubeReport {
  return { added: 0, linked: 0, updated: 0, hidden: 0, skipped: 0, errors: [] };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function sittingFor(durationMinutes: number | null): "hour" | "parts" | null {
  if (durationMinutes === null) return null;
  return durationMinutes <= HOUR_MINUTES ? "hour" : "parts";
}

function watchUrl(videoId: string): string {
  return `${WATCH_URL}${videoId}`;
}

function youtubeApiUrl(ids: string[], apiKey: string): string {
  const url = new URL(API_URL);
  url.searchParams.set("part", "contentDetails,status");
  url.searchParams.set("id", ids.join(","));
  url.searchParams.set("key", apiKey);
  return url.href;
}

function parseDurationSeconds(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    value.trim(),
  );
  if (match === null) return null;
  if (match.slice(1).every((part) => part === undefined)) return null;
  const weeks = Number(match[1] ?? 0);
  const days = Number(match[2] ?? 0);
  const hours = Number(match[3] ?? 0);
  const minutes = Number(match[4] ?? 0);
  const seconds = Number(match[5] ?? 0);
  const total = (((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60 + seconds;
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

function checkVideo(item: unknown): VideoState {
  if (item === undefined) {
    return { ok: false, reason: "видео не найдено в ответе API", malformed: false };
  }
  if (!isObject(item)) return { ok: false, reason: "неверные данные видео", malformed: true };
  const status = item.status;
  if (!isObject(status)) return { ok: false, reason: "нет статуса видео", malformed: true };
  if (status.privacyStatus !== "public") {
    return { ok: false, reason: "видео не опубликовано", malformed: false };
  }
  if (status.embeddable !== true) {
    return { ok: false, reason: "видео нельзя встроить", malformed: false };
  }
  const details = item.contentDetails;
  if (!isObject(details)) {
    return { ok: false, reason: "нет длительности видео", malformed: true };
  }
  if (details.regionRestriction !== undefined && details.regionRestriction !== null) {
    return { ok: false, reason: "видео ограничено по региону", malformed: false };
  }
  const durationSeconds = parseDurationSeconds(details.duration);
  if (durationSeconds === null) {
    return { ok: false, reason: "неверная длительность видео", malformed: true };
  }
  if (durationSeconds < MIN_DURATION_SECONDS) {
    return { ok: false, reason: "видео короче трёх минут", malformed: false };
  }
  return { ok: true, durationSeconds, durationMinutes: Math.round(durationSeconds / 60) };
}

interface VideoItems {
  items: Map<string, unknown>;
  /** Items of the answer that cannot be matched to a video id. */
  malformed: number;
}

function readVideoItems(data: unknown): VideoItems {
  if (!isObject(data) || !Array.isArray(data.items)) {
    throw new Error("Ответ API YouTube не содержит списка видео");
  }
  const items = new Map<string, unknown>();
  let malformed = 0;
  for (const item of data.items) {
    if (!isObject(item) || typeof item.id !== "string") {
      malformed += 1;
      continue;
    }
    items.set(item.id, item);
  }
  return { items, malformed };
}

function validateListed(listed: YoutubeListed[], report: YoutubeReport): ValidListed[] {
  const items: ValidListed[] = [];
  listed.forEach((raw, index) => {
    const row = index + 1;
    const videoId = typeof raw.videoId === "string" ? raw.videoId.trim() : "";
    if (!VIDEO_ID.test(videoId)) {
      report.errors.push(`Строка ${row}: неверный номер видео`);
      return;
    }
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    if (title === "") {
      report.errors.push(`Строка ${row} (${videoId}): пустое название`);
      return;
    }
    const author = typeof raw.author === "string" ? raw.author.trim() : "";
    if (author === "") {
      report.errors.push(`Строка ${row} (${videoId}): пустой автор`);
      return;
    }
    const topic = typeof raw.topic === "string" ? raw.topic.trim() : "";
    if (topic === "") {
      report.errors.push(`Строка ${row} (${videoId}): пустая тема`);
      return;
    }
    let narrator: string | null = null;
    if (raw.narrator !== undefined) {
      if (typeof raw.narrator !== "string") {
        report.errors.push(`Строка ${row} (${videoId}): неверный чтец`);
        return;
      }
      const trimmed = raw.narrator.trim();
      narrator = trimmed === "" ? null : trimmed;
    }
    items.push({ videoId, title, author, topic, narrator });
  });
  return items;
}

function linkValues(
  entryId: number,
  item: ValidListed,
  video: VideoState & { ok: true },
  position: number,
) {
  return {
    entryId,
    sourceId: SOURCE.id,
    url: watchUrl(item.videoId),
    narrator: item.narrator,
    durationMinutes: video.durationMinutes,
    position,
    access: "free" as const,
    basis: "rightsholder" as const,
  };
}

async function loadState(db: Database): Promise<CatalogueState> {
  const state: CatalogueState = {
    books: new Map(),
    slugs: new Set(),
    links: new Map(),
    maxPosition: new Map(),
  };

  const entryRows = await db
    .select({
      id: entries.id,
      kind: entries.kind,
      status: entries.status,
      title: entries.title,
      author: entries.author,
      slug: entries.slug,
    })
    .from(entries)
    .orderBy(entries.id);
  for (const row of entryRows) {
    state.slugs.add(row.slug);
    if (row.kind !== "audiobook" && row.kind !== "audio_drama") continue;
    const authors = splitAuthors(row.author);
    const key = workKey(row.title, authors);
    if (state.books.has(key)) continue;
    state.books.set(key, {
      id: row.id,
      status: row.status,
      title: row.title,
      author: row.author,
      authors,
      slug: row.slug,
    });
  }

  const linkRows = await db
    .select({
      id: links.id,
      entryId: links.entryId,
      sourceId: links.sourceId,
      url: links.url,
      narrator: links.narrator,
      durationMinutes: links.durationMinutes,
      position: links.position,
      hiddenAt: links.hiddenAt,
    })
    .from(links);
  for (const row of linkRows) {
    state.links.set(row.url, row);
    const current = state.maxPosition.get(row.entryId);
    if (current === undefined || row.position > current) {
      state.maxPosition.set(row.entryId, row.position);
    }
  }

  return state;
}

async function syncEpisode(
  tx: Transaction,
  entryId: number,
  item: ValidListed,
  video: VideoState & { ok: true },
): Promise<boolean> {
  const url = watchUrl(item.videoId);
  const [existing] = await tx
    .select({
      id: episodes.id,
      title: episodes.title,
      durationSeconds: episodes.durationSeconds,
      url: episodes.url,
      audioUrl: episodes.audioUrl,
      status: episodes.status,
    })
    .from(episodes)
    .where(and(eq(episodes.entryId, entryId), eq(episodes.key, item.videoId)))
    .limit(1);
  if (existing === undefined) {
    await tx.insert(episodes).values({
      entryId,
      key: item.videoId,
      title: item.title,
      durationSeconds: video.durationSeconds,
      url,
      audioUrl: null,
      status: "published",
    });
    return true;
  }
  if (
    existing.title === item.title &&
    existing.durationSeconds === video.durationSeconds &&
    existing.url === url &&
    existing.audioUrl === null &&
    existing.status === "published"
  ) {
    return false;
  }
  await tx
    .update(episodes)
    .set({
      title: item.title,
      durationSeconds: video.durationSeconds,
      url,
      audioUrl: null,
      status: "published",
    })
    .where(eq(episodes.id, existing.id));
  return true;
}

async function saveNewBook(
  db: Database,
  state: CatalogueState,
  item: ValidListed,
  video: VideoState & { ok: true },
  now: Date,
): Promise<void> {
  const authors = splitAuthors(item.author);
  const slug = chooseSlug(item.title, item.author, state.slugs);

  const saved = await db.transaction(async (tx) => {
    await tx.insert(sources).values(SOURCE).onConflictDoNothing();
    const [entry] = await tx
      .insert(entries)
      .values({
        slug,
        title: item.title,
        author: item.author,
        kind: "audiobook",
        status: "published",
        topicId: item.topic,
        sitting: sittingFor(video.durationMinutes),
        activities: [],
        addedOn: dayOf(now),
      })
      .returning({ id: entries.id });
    if (!entry) throw new Error("Не удалось сохранить книгу");
    const [link] = await tx
      .insert(links)
      .values(linkValues(entry.id, item, video, 0))
      .returning({ id: links.id });
    if (!link) throw new Error("Не удалось сохранить ссылку");
    await syncEpisode(tx, entry.id, item, video);
    return { entryId: entry.id, linkId: link.id };
  });

  const url = watchUrl(item.videoId);
  state.slugs.add(slug);
  state.books.set(workKey(item.title, authors), {
    id: saved.entryId,
    status: "published",
    title: item.title,
    author: item.author,
    authors,
    slug,
  });
  state.links.set(url, {
    id: saved.linkId,
    entryId: saved.entryId,
    sourceId: SOURCE.id,
    url,
    narrator: item.narrator,
    durationMinutes: video.durationMinutes,
    position: 0,
    hiddenAt: null,
  });
  state.maxPosition.set(saved.entryId, 0);
}

async function saveLink(
  db: Database,
  state: CatalogueState,
  entry: CatalogueBook,
  item: ValidListed,
  video: VideoState & { ok: true },
): Promise<void> {
  const position = (state.maxPosition.get(entry.id) ?? -1) + 1;
  const url = watchUrl(item.videoId);
  const linkId = await db.transaction(async (tx) => {
    await tx.insert(sources).values(SOURCE).onConflictDoNothing();
    const [link] = await tx
      .insert(links)
      .values(linkValues(entry.id, item, video, position))
      .returning({ id: links.id });
    if (!link) throw new Error("Не удалось сохранить ссылку");
    await syncEpisode(tx, entry.id, item, video);
    return link.id;
  });
  state.links.set(url, {
    id: linkId,
    entryId: entry.id,
    sourceId: SOURCE.id,
    url,
    narrator: item.narrator,
    durationMinutes: video.durationMinutes,
    position,
    hiddenAt: null,
  });
  state.maxPosition.set(entry.id, position);
}

async function updateLink(
  db: Database,
  entry: CatalogueBook,
  link: LinkState,
  item: ValidListed,
  video: VideoState & { ok: true },
): Promise<boolean> {
  const linkChanged =
    link.narrator !== item.narrator || link.durationMinutes !== video.durationMinutes;
  const changed = await db.transaction(async (tx) => {
    await tx.insert(sources).values(SOURCE).onConflictDoNothing();
    if (linkChanged) {
      await tx
        .update(links)
        .set({ narrator: item.narrator, durationMinutes: video.durationMinutes })
        .where(eq(links.id, link.id));
    }
    const episodeChanged = await syncEpisode(tx, entry.id, item, video);
    return linkChanged || episodeChanged;
  });
  if (linkChanged) {
    link.narrator = item.narrator;
    link.durationMinutes = video.durationMinutes;
  }
  return changed;
}

async function hideLink(db: Database, link: LinkState, reason: string, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(sources).values(SOURCE).onConflictDoNothing();
    await tx
      .update(links)
      .set({ hiddenAt: now, hiddenReason: reason })
      .where(eq(links.id, link.id));
  });
  link.hiddenAt = now;
}

async function processItem(
  db: Database,
  state: CatalogueState,
  item: ValidListed,
  video: VideoState,
  now: Date,
  report: YoutubeReport,
): Promise<void> {
  const entry = state.books.get(workKey(item.title, splitAuthors(item.author)));
  if (entry === undefined) {
    if (!video.ok) {
      report.errors.push(`${item.videoId}: ${video.reason}`);
      return;
    }
    await saveNewBook(db, state, item, video, now);
    report.added++;
    return;
  }
  if (entry.status === "rejected") {
    report.skipped++;
    return;
  }
  const url = watchUrl(item.videoId);
  const existingLink = state.links.get(url);
  if (existingLink === undefined) {
    if (!video.ok) {
      report.errors.push(`${item.videoId}: ${video.reason}`);
      return;
    }
    await saveLink(db, state, entry, item, video);
    report.linked++;
    return;
  }
  if (
    existingLink.sourceId !== SOURCE.id ||
    existingLink.entryId !== entry.id ||
    existingLink.hiddenAt !== null
  ) {
    report.skipped++;
    return;
  }
  if (!video.ok) {
    if (video.malformed) {
      report.errors.push(`${item.videoId}: ${video.reason}`);
      return;
    }
    await hideLink(db, existingLink, video.reason, now);
    report.hidden++;
    return;
  }
  if (await updateLink(db, entry, existingLink, item, video)) report.updated++;
}

function batchErrorLine(error: unknown, apiKey: string): string {
  let line = errorLine(error);
  if (apiKey !== "") {
    line = line.split(apiKey).join("[ключ]");
    const encoded = encodeURIComponent(apiKey);
    if (encoded !== apiKey) line = line.split(encoded).join("[ключ]");
  }
  line = line.replace(/https?:\/\/\S+/gu, "[адрес]");
  return line.slice(0, MAX_ERROR_LENGTH);
}

/**
 * Reads every listed book from the YouTube API in batches of fifty videos.
 * A failed batch or book is reported and does not stop the others.
 */
export async function collectYoutube(
  db: Database,
  listed: YoutubeListed[],
  fetchJson: FetchJson,
  apiKey: string,
  now: Date = new Date(),
): Promise<YoutubeReport> {
  const report = emptyReport();
  const state = await loadState(db);
  const items = validateListed(listed, report);
  const videos = new Map<ValidListed, VideoState>();

  for (let start = 0; start < items.length; start += BATCH_SIZE) {
    const batch = items.slice(start, start + BATCH_SIZE);
    const ids = batch.map((item) => item.videoId);
    const first = ids[0] ?? "";
    const last = ids[ids.length - 1] ?? "";
    try {
      const data = await fetchJson(youtubeApiUrl(ids, apiKey));
      const { items: rawItems, malformed } = readVideoItems(data);
      if (ids.length >= 2 && rawItems.size === 0 && malformed === 0) {
        throw new Error("Ответ API YouTube не содержит видео");
      }
      for (const item of batch) {
        const raw = rawItems.get(item.videoId);
        if (raw === undefined && malformed > 0) {
          videos.set(item, { ok: false, reason: "неверные данные видео", malformed: true });
        } else {
          videos.set(item, checkVideo(raw));
        }
      }
    } catch (error) {
      const line = batchErrorLine(error, apiKey);
      report.errors.push(`Партия ${first}–${last}: ${line}`);
    }
  }

  for (const item of items) {
    const video = videos.get(item);
    if (video === undefined) continue;
    try {
      await processItem(db, state, item, video, now, report);
    } catch (error) {
      const line = errorLine(error).slice(0, MAX_ERROR_LENGTH);
      report.errors.push(`${item.videoId}: ${line}`);
    }
  }
  return report;
}
