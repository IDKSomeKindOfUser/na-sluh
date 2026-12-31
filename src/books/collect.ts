/** One run of the collector over the recordings of akniga. */

import { ne } from "drizzle-orm";
import { slugify } from "../catalog/slug";
import type { Database } from "../db/client";
import { type BookPageOutcome, bookPages, entries, links } from "../db/schema";
import {
  type BookPage,
  NoAuthorError,
  parseBookPage,
  parseSitemap,
  parseSitemapIndex,
  type SitemapPage,
} from "./akniga";
import { slugMayMatch, workKey } from "./match";
import { displayAuthors } from "./names";
import { decideBook } from "./rules";

/** Downloads a sitemap or a page. It throws when it cannot be read. */
export type FetchPage = (url: string) => Promise<string>;

export const SITEMAP_INDEX_URL = "https://akniga.org/sitemap.xml";

export interface CollectOptions {
  now: Date;
  /** The most book pages one run reads. */
  maxPages: number;
  /** Waits between two requests, so the site is not flooded. */
  pause: () => Promise<void>;
}

export interface CollectAllOptions extends CollectOptions {
  /** Asked before every request; true finishes the run with what it has. */
  shouldStop?: () => boolean;
  /** Called after every requested book page. */
  onProgress?: (report: BookReport) => void;
}

export interface BookReport {
  /** Book pages read and decided about. */
  checked: number;
  /** New books on the site. */
  added: number;
  /** New books that wait for the owner. */
  review: number;
  /** New links of books the catalogue already had. */
  linked: number;
  skipped: number;
  /** One short line per sitemap or page that could not be read. */
  errors: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const FRESH_DAYS_MS = 7 * DAY_MS;
const MAX_ERROR_LENGTH = 200;
const BOOK_KINDS = ["audiobook", "audio_drama"] as const;

type EntryKind = "podcast" | "youtube" | "audiobook" | "audio_drama";
type BookKind = (typeof BOOK_KINDS)[number];
type EntryStatus = "published" | "review" | "rejected";

const isBookKind = (kind: EntryKind): kind is BookKind =>
  kind === "audiobook" || kind === "audio_drama";

interface CatalogueBook {
  id: number;
  kind: EntryKind;
  status: EntryStatus;
  title: string;
  author: string;
  authors: string[];
  slug: string;
}

interface LinkStats {
  maxPosition: number;
  visibleDurations: number[];
}

interface CatalogueState {
  books: CatalogueBook[];
  byWorkKey: Map<string, CatalogueBook>;
  byTitle: Map<string, CatalogueBook[]>;
  slugs: Set<string>;
  linkUrls: Set<string>;
  linkStats: Map<number, LinkStats>;
  pageUrls: Set<string>;
  blockedPageUrls: Set<string>;
}

interface SavedDecision {
  outcome: BookPageOutcome;
  reason: string | null;
}

interface PageWrite {
  url: string;
  outcome: BookPageOutcome;
  reason: string | null;
  entryId: number | null;
  checkedAt: Date;
}

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

function emptyReport(): BookReport {
  return { checked: 0, added: 0, review: 0, linked: 0, skipped: 0, errors: [] };
}

/**
 * One short line: the message goes to a public log. A database error of Drizzle carries
 * the whole query with book titles, so only its cause is kept.
 */
export function errorLine(error: unknown): string {
  const source =
    error instanceof Error && "params" in error ? (error.cause ?? "Ошибка базы данных") : error;
  const message = source instanceof Error ? source.message : String(source);
  const line = message.replace(/[\p{Cc}\s]+/gu, " ").trim();
  return line.slice(0, MAX_ERROR_LENGTH) || "Неизвестная ошибка";
}

function requester(fetchPage: FetchPage, pause: () => Promise<void>) {
  let first = true;
  return async (url: string): Promise<string> => {
    if (!first) await pause();
    first = false;
    return fetchPage(url);
  };
}

async function readSitemapIndex(
  request: (url: string) => Promise<string>,
  errors: string[],
): Promise<string[] | null> {
  try {
    const xml = await request(SITEMAP_INDEX_URL);
    return parseSitemapIndex(xml);
  } catch (error) {
    errors.push(errorLine(error));
    return null;
  }
}

async function readSitemaps(
  request: (url: string) => Promise<string>,
  urls: string[],
  errors: string[],
): Promise<SitemapPage[]> {
  const pages: SitemapPage[] = [];
  for (const url of urls) {
    try {
      const xml = await request(url);
      pages.push(...parseSitemap(xml));
    } catch (error) {
      errors.push(`${url}: ${errorLine(error)}`);
    }
  }
  return pages;
}

/** Makes authors from the catalogue string "Иванов Иван, Петров Пётр и Сидоров Семён". */
export function splitAuthors(author: string): string[] {
  return author
    .split(/\s*,\s*(?:и\s+)?|\s+и\s+/u)
    .map((name) => name.trim())
    .filter((name) => name !== "");
}

async function loadState(db: Database): Promise<CatalogueState> {
  const state: CatalogueState = {
    books: [],
    byWorkKey: new Map(),
    byTitle: new Map(),
    slugs: new Set(),
    linkUrls: new Set(),
    linkStats: new Map(),
    pageUrls: new Set(),
    blockedPageUrls: new Set(),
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
    if (!isBookKind(row.kind)) continue;
    const authors = splitAuthors(row.author);
    const book: CatalogueBook = {
      id: row.id,
      kind: row.kind,
      status: row.status,
      title: row.title,
      author: row.author,
      authors,
      slug: row.slug,
    };
    state.books.push(book);
    const key = workKey(book.title, book.authors);
    if (!state.byWorkKey.has(key)) state.byWorkKey.set(key, book);
    const titleKey = workKey(book.title, []);
    const sameTitle = state.byTitle.get(titleKey);
    if (sameTitle) sameTitle.push(book);
    else state.byTitle.set(titleKey, [book]);
  }

  const linkRows = await db
    .select({
      entryId: links.entryId,
      url: links.url,
      position: links.position,
      durationMinutes: links.durationMinutes,
      hiddenAt: links.hiddenAt,
    })
    .from(links);
  for (const row of linkRows) {
    state.linkUrls.add(row.url);
    let stats = state.linkStats.get(row.entryId);
    if (!stats) {
      stats = { maxPosition: -1, visibleDurations: [] };
      state.linkStats.set(row.entryId, stats);
    }
    if (row.position > stats.maxPosition) stats.maxPosition = row.position;
    if (row.hiddenAt === null && row.durationMinutes !== null) {
      stats.visibleDurations.push(row.durationMinutes);
    }
  }

  const pageRows = await db
    .select({ url: bookPages.url, outcome: bookPages.outcome })
    .from(bookPages);
  for (const row of pageRows) {
    state.pageUrls.add(row.url);
    if (row.outcome === "blocked") state.blockedPageUrls.add(row.url);
  }

  return state;
}

function nextPosition(state: CatalogueState, entryId: number): number {
  return (state.linkStats.get(entryId)?.maxPosition ?? -1) + 1;
}

function addLinkStats(
  state: CatalogueState,
  entryId: number,
  position: number,
  durationMinutes: number | null,
): void {
  let stats = state.linkStats.get(entryId);
  if (!stats) {
    stats = { maxPosition: -1, visibleDurations: [] };
    state.linkStats.set(entryId, stats);
  }
  if (position > stats.maxPosition) stats.maxPosition = position;
  if (durationMinutes !== null) stats.visibleDurations.push(durationMinutes);
}

function isFragment(state: CatalogueState, entryId: number, minutes: number | null): boolean {
  if (minutes === null) return false;
  const durations = state.linkStats.get(entryId)?.visibleDurations ?? [];
  return durations.some((known) => minutes * 2 < known);
}

function hasSameTitle(state: CatalogueState, page: BookPage, pageKey: string): boolean {
  const books = state.byTitle.get(workKey(page.title, [])) ?? [];
  return books.some((book) => workKey(book.title, book.authors) !== pageKey);
}

const MAX_SLUG_LENGTH = 180;
const RESERVED_SLUGS = new Set(["constructor", "prototype", "tostring"]);

function fitSlug(slug: string, suffix = ""): string {
  const base = slug.slice(0, Math.max(0, MAX_SLUG_LENGTH - suffix.length)).replace(/-+$/, "");
  return `${base}${suffix}`;
}

export function chooseSlug(title: string, author: string, used: Set<string>): string {
  const taken = (slug: string) => used.has(slug) || RESERVED_SLUGS.has(slug);
  const simple = fitSlug(slugify(title));
  if (!taken(simple)) return simple;
  const withAuthorBase = slugify(`${title} ${author}`);
  const withAuthor = fitSlug(withAuthorBase);
  if (!taken(withAuthor)) return withAuthor;
  let suffix = 2;
  while (taken(fitSlug(withAuthorBase, `-${suffix}`))) suffix++;
  return fitSlug(withAuthorBase, `-${suffix}`);
}

function linkValues(entryId: number, page: BookPage, position: number) {
  return {
    entryId,
    sourceId: "akniga",
    url: page.url,
    narrator: page.narrators.length === 0 ? null : page.narrators.join(", "),
    durationMinutes: page.durationMinutes,
    position,
    access: page.free ? ("free" as const) : ("paid" as const),
    basis: "platform_rules" as const,
  };
}

/** False when the owner has blocked the address, even while this run was reading it. */
async function saveBookPage(tx: Transaction, row: PageWrite): Promise<boolean> {
  const saved = await tx
    .insert(bookPages)
    .values(row)
    .onConflictDoUpdate({
      target: bookPages.url,
      set: {
        outcome: row.outcome,
        reason: row.reason,
        entryId: row.entryId,
        checkedAt: row.checkedAt,
      },
      setWhere: ne(bookPages.outcome, "blocked"),
    })
    .returning({ url: bookPages.url });
  return saved.length > 0;
}

async function saveSkipped(
  db: Database,
  state: CatalogueState,
  url: string,
  reason: string,
  now: Date,
): Promise<SavedDecision> {
  const row: PageWrite = {
    url,
    outcome: "skipped",
    reason,
    entryId: null,
    checkedAt: now,
  };
  await db.transaction(async (tx) => {
    await saveBookPage(tx, row);
  });
  state.pageUrls.add(url);
  return { outcome: "skipped", reason };
}

async function saveLinked(
  db: Database,
  state: CatalogueState,
  entryId: number,
  page: BookPage,
  now: Date,
): Promise<SavedDecision> {
  const position = nextPosition(state, entryId);
  const saved = await db.transaction(async (tx) => {
    const row: PageWrite = {
      url: page.url,
      outcome: "linked",
      reason: null,
      entryId,
      checkedAt: now,
    };
    if (!(await saveBookPage(tx, row))) return false;
    await tx.insert(links).values(linkValues(entryId, page, position));
    return true;
  });
  if (!saved) return { outcome: "blocked", reason: null };
  state.linkUrls.add(page.url);
  addLinkStats(state, entryId, position, page.durationMinutes);
  state.pageUrls.add(page.url);
  return { outcome: "linked", reason: null };
}

function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function processCollectPage(
  db: Database,
  state: CatalogueState,
  page: BookPage,
  now: Date,
): Promise<SavedDecision> {
  const pageKey = workKey(page.title, page.authors);
  const match = state.byWorkKey.get(pageKey);
  if (match !== undefined) {
    if (match.status === "rejected") {
      return saveSkipped(db, state, page.url, "rejected", now);
    }
    if (page.foreignLanguage) return saveSkipped(db, state, page.url, "language", now);
    if (isFragment(state, match.id, page.durationMinutes)) {
      return saveSkipped(db, state, page.url, "fragment", now);
    }
    return saveLinked(db, state, match.id, page, now);
  }

  const decision = decideBook(page);
  if (decision.action === "skip") {
    return saveSkipped(db, state, page.url, decision.reason, now);
  }

  let status: "published" | "review" = decision.action === "publish" ? "published" : "review";
  let reason: string | null = decision.action === "review" ? decision.reason : null;
  if (hasSameTitle(state, page, pageKey)) {
    status = "review";
    reason = "same_title";
  }

  const displayedAuthors = displayAuthors(page.authors);
  const author = displayedAuthors.join(", ");
  const slug = chooseSlug(page.title, page.authors.join(", "), state.slugs);
  const outcome: BookPageOutcome = status === "published" ? "added" : "review";
  const entryId = await db.transaction(async (tx) => {
    // The row is claimed first: a blocked address gets no book at all.
    const row: PageWrite = { url: page.url, outcome, reason, entryId: null, checkedAt: now };
    if (!(await saveBookPage(tx, row))) return null;
    const [inserted] = await tx
      .insert(entries)
      .values({
        slug,
        title: page.title,
        author,
        kind: decision.kind,
        status,
        topicId: decision.topic,
        sitting: decision.sitting,
        activities: [],
        addedOn: dayOf(now),
      })
      .returning({ id: entries.id });
    if (!inserted) throw new Error("Не удалось сохранить книгу");
    await tx.insert(links).values(linkValues(inserted.id, page, 0));
    await saveBookPage(tx, { ...row, entryId: inserted.id });
    return inserted.id;
  });
  if (entryId === null) return { outcome: "blocked", reason: null };

  const book: CatalogueBook = {
    id: entryId,
    kind: decision.kind,
    status,
    title: page.title,
    author,
    authors: displayedAuthors,
    slug,
  };
  state.slugs.add(slug);
  state.books.push(book);
  state.byWorkKey.set(pageKey, book);
  const titleKey = workKey(page.title, []);
  const sameTitle = state.byTitle.get(titleKey);
  if (sameTitle) sameTitle.push(book);
  else state.byTitle.set(titleKey, [book]);
  state.linkUrls.add(page.url);
  addLinkStats(state, entryId, 0, page.durationMinutes);
  state.pageUrls.add(page.url);

  return { outcome, reason };
}

async function processFoundPage(
  db: Database,
  state: CatalogueState,
  page: BookPage,
  now: Date,
): Promise<SavedDecision | null> {
  const match = state.byWorkKey.get(workKey(page.title, page.authors));
  if (match === undefined) return null;
  if (match.status === "rejected") {
    return saveSkipped(db, state, page.url, "rejected", now);
  }
  if (page.foreignLanguage) return saveSkipped(db, state, page.url, "language", now);
  if (isFragment(state, match.id, page.durationMinutes)) {
    return saveSkipped(db, state, page.url, "fragment", now);
  }
  return saveLinked(db, state, match.id, page, now);
}

function countDecision(report: BookReport, decision: SavedDecision): void {
  report.checked++;
  switch (decision.outcome) {
    case "added":
      report.added++;
      break;
    case "review":
      report.review++;
      break;
    case "linked":
      report.linked++;
      break;
    case "skipped":
      report.skipped++;
      break;
    case "blocked":
      break;
  }
}

/** From a page to its decision. A book that names no author is remembered and not asked again. */
/** The page arrived but the parser could make nothing of it. */
class UnreadablePageError extends Error {}

async function readPage(
  db: Database,
  state: CatalogueState,
  html: string,
  url: string,
  now: Date,
): Promise<SavedDecision> {
  let page: BookPage;
  try {
    page = parseBookPage(html, url, { requireAccess: true });
  } catch (error) {
    if (!(error instanceof NoAuthorError)) throw new UnreadablePageError(errorLine(error));
    return saveSkipped(db, state, url, "no_author", now);
  }
  return processCollectPage(db, state, page, now);
}

function collectCandidates(
  state: CatalogueState,
  pages: SitemapPage[],
  options: CollectOptions,
): string[] {
  const cutoff = options.now.getTime() - FRESH_DAYS_MS;
  const fresh = new Map<string, { url: string; lastmod: Date }>();
  for (const page of pages) {
    const lastmod = page.lastmod;
    if (lastmod === null || lastmod.getTime() < cutoff) continue;
    if (state.linkUrls.has(page.url) || state.pageUrls.has(page.url)) continue;
    const previous = fresh.get(page.url);
    if (!previous || lastmod.getTime() > previous.lastmod.getTime()) {
      fresh.set(page.url, { url: page.url, lastmod });
    }
  }
  const limit = Math.max(0, Math.floor(options.maxPages));
  return [...fresh.values()]
    .sort((a, b) => b.lastmod.getTime() - a.lastmod.getTime())
    .slice(0, limit)
    .map((page) => page.url);
}

function findCandidates(
  state: CatalogueState,
  pages: SitemapPage[],
  options: CollectOptions,
): string[] {
  const limit = Math.max(0, Math.floor(options.maxPages));
  if (limit === 0) return [];
  const eligible = state.books.filter((book) => book.status !== "rejected");
  if (eligible.length === 0) return [];
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    if (urls.length >= limit) break;
    if (seen.has(page.url)) continue;
    if (state.linkUrls.has(page.url) || state.blockedPageUrls.has(page.url)) continue;
    if (!eligible.some((book) => slugMayMatch(page.url, book.title, book.authors))) continue;
    seen.add(page.url);
    urls.push(page.url);
  }
  return urls;
}

/** New recordings: the two newest sitemaps, pages changed in the last seven days. */
export async function collectBooks(
  db: Database,
  fetchPage: FetchPage,
  options: CollectOptions,
): Promise<BookReport> {
  const report = emptyReport();
  const request = requester(fetchPage, options.pause);
  const sitemaps = await readSitemapIndex(request, report.errors);
  if (sitemaps === null) return report;
  const pages = await readSitemaps(request, sitemaps.slice(-2), report.errors);
  const state = await loadState(db);
  const candidates = collectCandidates(state, pages, options);

  for (const url of candidates) {
    try {
      const html = await request(url);
      countDecision(report, await readPage(db, state, html, url, options.now));
    } catch (error) {
      report.errors.push(`${url}: ${errorLine(error)}`);
    }
  }
  return report;
}

/** Pages of one map that are still unknown: newest lastmod first, undated last. */
function allCandidates(state: CatalogueState, pages: SitemapPage[]): string[] {
  const unique = new Map<string, { url: string; lastmod: Date | null }>();
  for (const page of pages) {
    if (state.linkUrls.has(page.url) || state.pageUrls.has(page.url)) continue;
    const lastmod = page.lastmod;
    const previous = unique.get(page.url);
    if (
      !previous ||
      (lastmod !== null && (previous.lastmod === null || lastmod > previous.lastmod))
    ) {
      unique.set(page.url, { url: page.url, lastmod });
    }
  }
  return [...unique.values()]
    .sort((a, b) => {
      if (a.lastmod === null && b.lastmod === null) return 0;
      if (a.lastmod === null) return 1;
      if (b.lastmod === null) return -1;
      return b.lastmod.getTime() - a.lastmod.getTime();
    })
    .map((page) => page.url);
}

/**
 * Every book of the source: maps from the last to the first, one map in memory at a time.
 * Stops on the page limit, on a request to stop, after five failed requests in a row or after
 * thirty unreadable pages in a row: that many means the source has changed its pages.
 *
 * An unreadable page is remembered as skipped once a later page is read well, so the next run
 * does not start with the same pages and stop on them.
 */
export async function collectAllBooks(
  db: Database,
  fetchPage: FetchPage,
  options: CollectAllOptions,
): Promise<BookReport> {
  const report = emptyReport();
  const stopped = (): boolean => options.shouldStop?.() === true;
  const request = requester(fetchPage, options.pause);
  if (stopped()) return report;
  const sitemaps = await readSitemapIndex(request, report.errors);
  if (sitemaps === null) return report;
  const state = await loadState(db);
  const limit = Math.max(0, Math.floor(options.maxPages));
  let requested = 0;
  let failures = 0;
  let unreadableInRow = 0;
  const unreadable: string[] = [];

  for (const mapUrl of [...sitemaps].reverse()) {
    if (stopped() || requested >= limit) return report;
    let pages: SitemapPage[];
    try {
      const xml = await request(mapUrl);
      pages = parseSitemap(xml);
    } catch (error) {
      report.errors.push(`${mapUrl}: ${errorLine(error)}`);
      continue;
    }

    for (const url of allCandidates(state, pages)) {
      if (stopped() || requested >= limit) return report;
      requested++;
      try {
        const html = await request(url);
        countDecision(report, await readPage(db, state, html, url, options.now));
        failures = 0;
        unreadableInRow = 0;
        for (const bad of unreadable.splice(0)) {
          await saveSkipped(db, state, bad, "unreadable", options.now);
        }
      } catch (error) {
        const line = errorLine(error);
        report.errors.push(`${url}: ${line}`);
        if (error instanceof UnreadablePageError) {
          unreadable.push(url);
          unreadableInRow++;
          failures = 0;
        } else if (!/статусом (404|410)$/.test(line)) {
          // A removed page says nothing about the source: a row of them must not end the run.
          failures++;
        }
      }
      options.onProgress?.(report);
      if (failures >= 5 || unreadableInRow >= 30) return report;
    }
  }
  return report;
}

/**
 * Looks through every sitemap for recordings of the books the catalogue already has
 * and adds their links. It never adds a book.
 */
export async function findRecordings(
  db: Database,
  fetchPage: FetchPage,
  options: CollectOptions,
): Promise<BookReport> {
  const report = emptyReport();
  const request = requester(fetchPage, options.pause);
  const sitemaps = await readSitemapIndex(request, report.errors);
  if (sitemaps === null) return report;
  const pages = await readSitemaps(request, sitemaps, report.errors);
  const state = await loadState(db);
  const candidates = findCandidates(state, pages, options);

  for (const url of candidates) {
    try {
      const html = await request(url);
      const page = parseBookPage(html, url, { requireAccess: true });
      const decision = await processFoundPage(db, state, page, options.now);
      if (decision !== null) countDecision(report, decision);
    } catch (error) {
      report.errors.push(`${url}: ${errorLine(error)}`);
    }
  }
  return report;
}
