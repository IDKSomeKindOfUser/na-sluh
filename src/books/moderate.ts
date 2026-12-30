/** The owner's decisions about collected books and removed links, run by `npm run books`. */

import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Database } from "../db/client";
import { bookPages, entries, links } from "../db/schema";

export interface QueuedBook {
  id: number;
  title: string;
  author: string;
  reason: string | null;
  /** The address of the first visible link. */
  url: string | null;
}

export interface RemovedLink {
  url: string;
  reason: string;
  removedAt: Date;
}

const BOOK_KINDS = ["audiobook", "audio_drama"] as const;
const MAX_INTEGER = 2_147_483_647;

/** Collected books that wait for the owner, newest first. */
export async function bookQueue(db: Database): Promise<QueuedBook[]> {
  const books = await db
    .select({ id: entries.id, title: entries.title, author: entries.author })
    .from(entries)
    .where(and(inArray(entries.kind, BOOK_KINDS), eq(entries.status, "review")))
    .orderBy(desc(entries.id));
  if (books.length === 0) return [];
  const ids = books.map((book) => book.id);

  const visibleLinks = await db
    .select({ entryId: links.entryId, url: links.url })
    .from(links)
    .where(and(inArray(links.entryId, ids), isNull(links.hiddenAt)))
    .orderBy(asc(links.position), asc(links.id));
  const firstUrl = new Map<number, string>();
  for (const link of visibleLinks) {
    if (!firstUrl.has(link.entryId)) firstUrl.set(link.entryId, link.url);
  }

  const reasonRows = await db
    .select({
      entryId: bookPages.entryId,
      reason: bookPages.reason,
      outcome: bookPages.outcome,
    })
    .from(bookPages)
    .where(and(inArray(bookPages.entryId, ids), isNotNull(bookPages.reason)))
    .orderBy(asc(bookPages.checkedAt), asc(bookPages.url));
  const reasons = new Map<number, { reason: string; review: boolean }>();
  for (const row of reasonRows) {
    if (row.entryId === null || row.reason === null) continue;
    const current = reasons.get(row.entryId);
    const review = row.outcome === "review";
    if (current === undefined || review || !current.review) {
      reasons.set(row.entryId, { reason: row.reason, review });
    }
  }

  const queue: QueuedBook[] = [];
  for (const book of books) {
    const url = firstUrl.get(book.id);
    if (url === undefined) continue;
    queue.push({ ...book, reason: reasons.get(book.id)?.reason ?? null, url });
  }
  return queue;
}

/**
 * Publishes or rejects a book by its number or page address. A rejected book stays in the
 * table, so the collector neither adds it again nor gives it links. False when not found.
 */
export async function setBookStatus(
  db: Database,
  book: number | string,
  status: "published" | "rejected",
): Promise<boolean> {
  if (typeof book === "number" && (!Number.isInteger(book) || book < 1 || book > MAX_INTEGER)) {
    return false;
  }
  const byBook = typeof book === "number" ? eq(entries.id, book) : eq(entries.slug, book);
  const updated = await db
    .update(entries)
    .set({ status })
    .where(and(byBook, inArray(entries.kind, BOOK_KINDS)))
    .returning({ id: entries.id });
  return updated.length > 0;
}

/**
 * The ways one address may be written, and the usual one. Some addresses need their query,
 * others arrive from a complaint with tracking, "www" or a slash added.
 */
function addressForms(url: string): { forms: string[]; usual: string } {
  const written = url.trim();
  let parsed: URL;
  try {
    parsed = new URL(written);
  } catch {
    throw new Error("Адрес ссылки должен начинаться с https://");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Адрес ссылки должен начинаться с https://");
  }
  const bare = written.replace(/[?#][\s\S]*$/u, "");
  const forms = [written, parsed.href, bare];
  if (!/^(www\.)?akniga\.org$/.test(parsed.hostname)) return { forms, usual: bare };
  const path = parsed.pathname.replace(/\/+$/, "");
  for (const host of ["akniga.org", "www.akniga.org"]) {
    forms.push(`https://${host}${path}`, `https://${host}${path}/`);
  }
  return { forms, usual: `https://akniga.org${path}` };
}

/**
 * Takes a link down after a complaint. "hidden": the link was in the catalogue.
 * "blocked": it was not, and now the collector will never add it.
 */
export async function removeLink(
  db: Database,
  url: string,
  reason: string,
  now: Date,
): Promise<"hidden" | "blocked"> {
  const cleanReason = reason.trim();
  if (cleanReason === "") throw new Error("Укажите причину");
  const { forms, usual } = addressForms(url);

  return db.transaction(async (tx) => {
    const found = await tx.select({ url: links.url }).from(links).where(inArray(links.url, forms));
    // Only the usual form of akniga is ever collected, so it is the one to block.
    const stored = forms.find((form) => found.some((link) => link.url === form));
    const address = usual.startsWith("https://akniga.org/") ? usual : (stored ?? usual);
    // Blocked first: a collector that is saving this address right now is waited for,
    // and the update below then sees its link.
    await tx
      .insert(bookPages)
      .values({ url: address, outcome: "blocked", reason: cleanReason, checkedAt: now })
      .onConflictDoUpdate({
        target: bookPages.url,
        set: { outcome: "blocked", reason: cleanReason, checkedAt: now },
      });
    const hidden = await tx
      .update(links)
      .set({ hiddenAt: now, hiddenReason: cleanReason })
      .where(inArray(links.url, forms))
      .returning({ id: links.id });
    return hidden.length > 0 ? ("hidden" as const) : ("blocked" as const);
  });
}

/** Every removed or blocked link, newest first. */
export async function removedLinks(db: Database): Promise<RemovedLink[]> {
  const linkRows = await db
    .select({ url: links.url, hiddenAt: links.hiddenAt, hiddenReason: links.hiddenReason })
    .from(links);
  const linkUrls = new Set(linkRows.map((row) => row.url));
  const removed: RemovedLink[] = [];
  for (const row of linkRows) {
    if (row.hiddenAt === null) continue;
    removed.push({
      url: row.url,
      reason: row.hiddenReason ?? "",
      removedAt: row.hiddenAt,
    });
  }

  const blockedRows = await db
    .select({ url: bookPages.url, reason: bookPages.reason, removedAt: bookPages.checkedAt })
    .from(bookPages)
    .where(eq(bookPages.outcome, "blocked"));
  for (const row of blockedRows) {
    if (linkUrls.has(row.url)) continue;
    removed.push({ url: row.url, reason: row.reason ?? "", removedAt: row.removedAt });
  }

  return removed.sort(
    (a, b) =>
      b.removedAt.getTime() - a.removedAt.getTime() || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0),
  );
}
