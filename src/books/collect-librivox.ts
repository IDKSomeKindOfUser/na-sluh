/** One run of the LibriVox collector over the books listed in data/librivox-books.json. */

import { eq } from "drizzle-orm";
import type { Database } from "../db/client";
import { entries, episodes, links, sources } from "../db/schema";
import { chooseSlug, errorLine, splitAuthors } from "./collect";
import { type LibrivoxBook, librivoxApiUrl, parseLibrivoxBook } from "./librivox";
import { workKey } from "./match";

export interface LibrivoxListed {
  id: string;
  title: string;
  author: string;
  topic: string;
}

export interface LibrivoxReport {
  /** New books added to the catalogue. */
  added: number;
  /** New links of books the catalogue already had. */
  linked: number;
  /** Existing visible LibriVox links refreshed from the API. */
  updated: number;
  /** Rejected books and hidden LibriVox links. */
  skipped: number;
  /** One short line per book that could not be read or saved. */
  errors: string[];
}

export type FetchJson = (url: string) => Promise<unknown>;

const SOURCE = { id: "librivox", name: "LibriVox", host: "librivox.org" } as const;
const HOUR_MINUTES = 60;
const MAX_ERROR_LENGTH = 200;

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

function emptyReport(): LibrivoxReport {
  return { added: 0, linked: 0, updated: 0, skipped: 0, errors: [] };
}

function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function sittingFor(durationMinutes: number | null): "hour" | "parts" | null {
  if (durationMinutes === null) return null;
  return durationMinutes <= HOUR_MINUTES ? "hour" : "parts";
}

function chapterKey(bookId: string, number: number): string {
  return `librivox:${bookId}:${String(number).padStart(3, "0")}`;
}

function linkValues(entryId: number, book: LibrivoxBook, position: number) {
  return {
    entryId,
    sourceId: SOURCE.id,
    url: book.url,
    narrator: book.narrator,
    durationMinutes: book.durationMinutes,
    position,
    access: "free" as const,
    basis: "public_domain" as const,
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

/** Adds missing chapters, refreshes changed ones and removes chapters the book no longer has. */
async function syncChapters(
  tx: Transaction,
  entryId: number,
  book: LibrivoxBook,
): Promise<boolean> {
  const prefix = `librivox:${book.id}:`;
  const rows = await tx
    .select({
      id: episodes.id,
      key: episodes.key,
      title: episodes.title,
      durationSeconds: episodes.durationSeconds,
      url: episodes.url,
      audioUrl: episodes.audioUrl,
      status: episodes.status,
    })
    .from(episodes)
    .where(eq(episodes.entryId, entryId));

  const existing = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    if (row.key.startsWith(prefix)) existing.set(row.key, row);
  }
  const wanted = new Map(
    book.chapters.map((chapter) => [chapterKey(book.id, chapter.number), chapter]),
  );
  if (wanted.size * 2 < existing.size) {
    throw new Error(`Ответ LibriVox содержит мало глав: ${wanted.size} из ${existing.size}`);
  }

  let changed = false;
  for (const [key, chapter] of wanted) {
    const row = existing.get(key);
    if (row === undefined) {
      await tx.insert(episodes).values({
        entryId,
        key,
        title: chapter.title,
        durationSeconds: chapter.durationSeconds,
        url: book.url,
        audioUrl: chapter.audioUrl,
        status: "published",
      });
      changed = true;
      continue;
    }
    if (
      row.title === chapter.title &&
      row.durationSeconds === chapter.durationSeconds &&
      row.url === book.url &&
      row.audioUrl === chapter.audioUrl &&
      row.status === "published"
    ) {
      continue;
    }
    await tx
      .update(episodes)
      .set({
        title: chapter.title,
        durationSeconds: chapter.durationSeconds,
        url: book.url,
        audioUrl: chapter.audioUrl,
        status: "published",
      })
      .where(eq(episodes.id, row.id));
    changed = true;
  }
  for (const [key, row] of existing) {
    if (wanted.has(key)) continue;
    await tx.delete(episodes).where(eq(episodes.id, row.id));
    changed = true;
  }
  return changed;
}

async function saveNewBook(
  db: Database,
  state: CatalogueState,
  listed: LibrivoxListed,
  book: LibrivoxBook,
  now: Date,
): Promise<void> {
  const title = listed.title.trim();
  const author = listed.author.trim();
  const authors = splitAuthors(author);
  const slug = chooseSlug(title, author, state.slugs);

  const saved = await db.transaction(async (tx) => {
    await tx.insert(sources).values(SOURCE).onConflictDoNothing();
    const [entry] = await tx
      .insert(entries)
      .values({
        slug,
        title,
        author,
        kind: "audiobook",
        status: "published",
        topicId: listed.topic,
        sitting: sittingFor(book.durationMinutes),
        activities: [],
        addedOn: dayOf(now),
      })
      .returning({ id: entries.id });
    if (!entry) throw new Error("Не удалось сохранить книгу");
    const [link] = await tx
      .insert(links)
      .values(linkValues(entry.id, book, 0))
      .returning({ id: links.id });
    if (!link) throw new Error("Не удалось сохранить ссылку");
    await syncChapters(tx, entry.id, book);
    return { entryId: entry.id, linkId: link.id };
  });

  state.slugs.add(slug);
  state.books.set(workKey(title, authors), {
    id: saved.entryId,
    status: "published",
    title,
    author,
    authors,
    slug,
  });
  state.links.set(book.url, {
    id: saved.linkId,
    entryId: saved.entryId,
    sourceId: SOURCE.id,
    url: book.url,
    narrator: book.narrator,
    durationMinutes: book.durationMinutes,
    position: 0,
    hiddenAt: null,
  });
  state.maxPosition.set(saved.entryId, 0);
}

async function saveLink(
  db: Database,
  state: CatalogueState,
  entry: CatalogueBook,
  book: LibrivoxBook,
): Promise<void> {
  const position = (state.maxPosition.get(entry.id) ?? -1) + 1;
  const linkId = await db.transaction(async (tx) => {
    await tx.insert(sources).values(SOURCE).onConflictDoNothing();
    const [link] = await tx
      .insert(links)
      .values(linkValues(entry.id, book, position))
      .returning({ id: links.id });
    if (!link) throw new Error("Не удалось сохранить ссылку");
    await syncChapters(tx, entry.id, book);
    return link.id;
  });
  state.links.set(book.url, {
    id: linkId,
    entryId: entry.id,
    sourceId: SOURCE.id,
    url: book.url,
    narrator: book.narrator,
    durationMinutes: book.durationMinutes,
    position,
    hiddenAt: null,
  });
  state.maxPosition.set(entry.id, position);
}

async function updateLink(
  db: Database,
  entry: CatalogueBook,
  link: LinkState,
  book: LibrivoxBook,
): Promise<boolean> {
  const linkChanged =
    link.narrator !== book.narrator || link.durationMinutes !== book.durationMinutes;
  const changed = await db.transaction(async (tx) => {
    await tx.insert(sources).values(SOURCE).onConflictDoNothing();
    if (linkChanged) {
      await tx
        .update(links)
        .set({ narrator: book.narrator, durationMinutes: book.durationMinutes })
        .where(eq(links.id, link.id));
    }
    const chaptersChanged = await syncChapters(tx, entry.id, book);
    return linkChanged || chaptersChanged;
  });
  if (linkChanged) {
    link.narrator = book.narrator;
    link.durationMinutes = book.durationMinutes;
  }
  return changed;
}

function cleanLine(value: string): string {
  return value.replace(/[\p{Cc}\s]+/gu, " ").trim();
}

/**
 * Reads every listed book from the API, one request at a time with a pause between them.
 * A failed book is reported and does not stop the others.
 */
export async function collectLibrivox(
  db: Database,
  listed: LibrivoxListed[],
  fetchJson: FetchJson,
  pause: () => Promise<void>,
  now: Date = new Date(),
): Promise<LibrivoxReport> {
  const report = emptyReport();
  const state = await loadState(db);
  let first = true;
  const request = async (url: string): Promise<unknown> => {
    if (!first) await pause();
    first = false;
    return fetchJson(url);
  };

  for (const item of listed) {
    try {
      const data = await request(librivoxApiUrl(item.id));
      const book = parseLibrivoxBook(data);
      if (book.id !== item.id) {
        throw new Error(`Ответ LibriVox относится к книге ${cleanLine(book.id)}`);
      }
      const entry = state.books.get(workKey(item.title, splitAuthors(item.author)));
      if (entry === undefined) {
        await saveNewBook(db, state, item, book, now);
        report.added++;
        continue;
      }
      if (entry.status === "rejected") {
        report.skipped++;
        continue;
      }
      const existingLink = state.links.get(book.url);
      if (existingLink === undefined) {
        await saveLink(db, state, entry, book);
        report.linked++;
        continue;
      }
      if (
        existingLink.hiddenAt !== null ||
        existingLink.sourceId !== SOURCE.id ||
        existingLink.entryId !== entry.id
      ) {
        report.skipped++;
        continue;
      }
      const changed = await updateLink(db, entry, existingLink, book);
      if (changed) report.updated++;
    } catch (error) {
      const line = errorLine(error).slice(0, MAX_ERROR_LENGTH);
      report.errors.push(`${cleanLine(item.id)}: ${line}`);
    }
  }
  return report;
}
