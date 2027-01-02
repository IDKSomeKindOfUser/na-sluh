/** Moves published books, their links and page decisions to another database, adding only. */

import { and, count, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Database } from "../db/client";
import { type BookPageOutcome, bookPages, entries, links, sources, topics } from "../db/schema";
import { chooseSlug, splitAuthors } from "./collect";
import { workKey } from "./match";

export interface TransferManifest {
  entryIds: number[];
  linkIds: number[];
  pageUrls: string[];
}

export interface TransferReport {
  newBooks: number;
  addedLinks: number;
  newLinks: number;
  newPages: number;
  manifest: TransferManifest;
}

export interface TransferOptions {
  /** Only counts what would be added and writes nothing. */
  dryRun?: boolean;
  /** Books per transaction. */
  batchSize?: number;
  /** Called after every committed batch with the rows of that batch. */
  onBatch?: (inserted: TransferManifest) => void | Promise<void>;
}

const BOOK_KINDS = ["audiobook", "audio_drama"] as const;
const DEFAULT_BATCH_SIZE = 1000;
/** Postgres takes at most 65535 bound parameters; keep a margin. */
const SAFE_PARAMETERS = 50_000;
const UNDO_CHUNK = 5000;
const RESERVED_SLUGS = new Set(["constructor", "prototype", "tostring", "__proto__"]);

const ENTRY_COLUMNS = 16;
const LINK_COLUMNS = 9;
const PAGE_COLUMNS = 5;

type EntryStatus = "published" | "review" | "rejected";
type BookKind = (typeof BOOK_KINDS)[number];
type EntrySelect = typeof entries.$inferSelect;
type EntryInsert = typeof entries.$inferInsert;
type LinkSelect = typeof links.$inferSelect;
type LinkInsert = typeof links.$inferInsert;
type PageInsert = typeof bookPages.$inferInsert;

function isBookKind(kind: string): kind is BookKind {
  return kind === "audiobook" || kind === "audio_drama";
}

function chunkBy<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

function insertChunks<T>(rows: T[], columns: number): T[][] {
  const size = Math.max(1, Math.floor(SAFE_PARAMETERS / columns));
  return chunkBy(rows, size);
}

interface TargetEntry {
  id: number;
  slug: string;
  legacyId: string | null;
  kind: EntrySelect["kind"];
  status: EntryStatus;
  title: string;
  author: string;
}

interface PlannedLink {
  url: string;
  narrator: string | null;
  durationMinutes: number | null;
  position: number;
  access: LinkSelect["access"];
  isSearch: boolean;
  basis: LinkSelect["basis"];
}

type PageEntryRef = { kind: "none" } | { kind: "id"; id: number } | { kind: "slug"; slug: string };

interface PlannedPage {
  url: string;
  outcome: BookPageOutcome;
  reason: string | null;
  entry: PageEntryRef;
  checkedAt: Date;
}

interface MatchedPlan {
  kind: "matched";
  sourceEntryId: number;
  targetEntryId: number;
  links: PlannedLink[];
  pages: PlannedPage[];
}

interface NewPlan {
  kind: "new";
  sourceEntryId: number;
  slug: string;
  entry: EntryInsert;
  links: PlannedLink[];
  pages: PlannedPage[];
}

type BookPlan = MatchedPlan | NewPlan;

/** Counts published books and audio dramas in the target. */
export async function countPublishedBooks(db: Database): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(entries)
    .where(and(eq(entries.status, "published"), inArray(entries.kind, [...BOOK_KINDS])));
  return Number(row?.value ?? 0);
}

function requireId(map: Map<string, number>, key: string, what: string): number {
  const id = map.get(key);
  if (id === undefined) throw new Error(`Не удалось найти новую запись: ${what}`);
  return id;
}

/** Copies published books with their akniga links and page decisions. It never updates or deletes. */
export async function transferBooks(
  source: Database,
  target: Database,
  options: TransferOptions = {},
): Promise<TransferReport> {
  const dryRun = options.dryRun === true;

  const sourceEntries = await source
    .select({
      id: entries.id,
      slug: entries.slug,
      legacyId: entries.legacyId,
      kind: entries.kind,
      title: entries.title,
      author: entries.author,
      note: entries.note,
      topicId: entries.topicId,
      activities: entries.activities,
      sitting: entries.sitting,
      ownerPick: entries.ownerPick,
      cover: entries.cover,
      coverWidth: entries.coverWidth,
      coverHeight: entries.coverHeight,
      color: entries.color,
      addedOn: entries.addedOn,
    })
    .from(entries)
    .where(and(inArray(entries.kind, [...BOOK_KINDS]), eq(entries.status, "published")))
    .orderBy(entries.id);
  const sourceLinkRows = await source
    .select({
      id: links.id,
      entryId: links.entryId,
      url: links.url,
      narrator: links.narrator,
      durationMinutes: links.durationMinutes,
      position: links.position,
      access: links.access,
      isSearch: links.isSearch,
      basis: links.basis,
    })
    .from(links)
    .where(and(eq(links.sourceId, "akniga"), isNull(links.hiddenAt)))
    .orderBy(links.entryId, links.position, links.id);
  const sourcePageRows = await source
    .select({
      url: bookPages.url,
      outcome: bookPages.outcome,
      reason: bookPages.reason,
      entryId: bookPages.entryId,
      checkedAt: bookPages.checkedAt,
    })
    .from(bookPages)
    .orderBy(bookPages.url);

  const targetEntryRows = await target
    .select({
      id: entries.id,
      slug: entries.slug,
      legacyId: entries.legacyId,
      kind: entries.kind,
      status: entries.status,
      title: entries.title,
      author: entries.author,
    })
    .from(entries)
    .orderBy(entries.id);
  const targetLinkRows = await target
    .select({
      entryId: links.entryId,
      url: links.url,
      position: links.position,
    })
    .from(links)
    .orderBy(links.id);
  const targetPageRows = await target
    .select({ url: bookPages.url, outcome: bookPages.outcome })
    .from(bookPages);
  const topicRows = await target.select({ id: topics.id }).from(topics);
  const sourceRows = await target.select({ id: sources.id }).from(sources);

  const targetEntriesById = new Map<number, TargetEntry>();
  const usedSlugs = new Set<string>();
  const legacyTargets = new Map<string, TargetEntry>();
  const targetBooks: TargetEntry[] = [];
  for (const row of targetEntryRows) {
    const entry: TargetEntry = {
      id: row.id,
      slug: row.slug,
      legacyId: row.legacyId,
      kind: row.kind,
      status: row.status,
      title: row.title,
      author: row.author,
    };
    targetEntriesById.set(entry.id, entry);
    usedSlugs.add(entry.slug);
    if (entry.legacyId !== null && !legacyTargets.has(entry.legacyId)) {
      legacyTargets.set(entry.legacyId, entry);
    }
    if (isBookKind(entry.kind)) targetBooks.push(entry);
  }

  const byWorkKey = new Map<string, TargetEntry>();
  const byTitle = new Map<string, TargetEntry[]>();
  for (const book of targetBooks) {
    const key = workKey(book.title, splitAuthors(book.author));
    if (!byWorkKey.has(key)) byWorkKey.set(key, book);
    const titleKey = workKey(book.title, []);
    const sameTitle = byTitle.get(titleKey);
    if (sameTitle) sameTitle.push(book);
    else byTitle.set(titleKey, [book]);
  }

  const targetLinkByUrl = new Map<string, number>();
  const maxPositions = new Map<number, number>();
  for (const row of targetLinkRows) {
    targetLinkByUrl.set(row.url, row.entryId);
    const previous = maxPositions.get(row.entryId);
    if (previous === undefined || row.position > previous) {
      maxPositions.set(row.entryId, row.position);
    }
  }
  const nextPosition = (entryId: number): number => {
    const position = (maxPositions.get(entryId) ?? -1) + 1;
    maxPositions.set(entryId, position);
    return position;
  };

  const targetPageUrls = new Set<string>();
  const blockedPageUrls = new Set<string>();
  for (const row of targetPageRows) {
    targetPageUrls.add(row.url);
    if (row.outcome === "blocked") blockedPageUrls.add(row.url);
  }
  const topicIds = new Set(topicRows.map((row) => row.id));
  const sourceIds = new Set(sourceRows.map((row) => row.id));

  const sourceLinksByEntry = new Map<number, typeof sourceLinkRows>();
  for (const row of sourceLinkRows) {
    const list = sourceLinksByEntry.get(row.entryId);
    if (list) list.push(row);
    else sourceLinksByEntry.set(row.entryId, [row]);
  }

  const finalLinkUrls = new Set(targetLinkByUrl.keys());
  const plans: BookPlan[] = [];
  const planBySourceEntry = new Map<number, BookPlan>();
  let newBooks = 0;
  let addedLinks = 0;
  let newLinks = 0;

  for (const entry of sourceEntries) {
    const available = (sourceLinksByEntry.get(entry.id) ?? []).filter(
      (link) => !blockedPageUrls.has(link.url),
    );
    if (available.length === 0) continue;

    let matched: TargetEntry | undefined;
    if (entry.legacyId !== null) matched = legacyTargets.get(entry.legacyId);
    if (!matched) {
      for (const link of available) {
        const entryId = targetLinkByUrl.get(link.url);
        if (entryId !== undefined) {
          matched = targetEntriesById.get(entryId);
          break;
        }
      }
    }
    if (!matched) {
      matched = byWorkKey.get(workKey(entry.title, splitAuthors(entry.author)));
    }

    if (matched) {
      if (matched.status === "rejected") continue;
      const plan: MatchedPlan = {
        kind: "matched",
        sourceEntryId: entry.id,
        targetEntryId: matched.id,
        links: [],
        pages: [],
      };
      for (const link of available) {
        if (targetLinkByUrl.has(link.url)) continue;
        plan.links.push({
          url: link.url,
          narrator: link.narrator,
          durationMinutes: link.durationMinutes,
          position: nextPosition(matched.id),
          access: link.access,
          isSearch: link.isSearch,
          basis: link.basis,
        });
        finalLinkUrls.add(link.url);
      }
      addedLinks += plan.links.length;
      newLinks += plan.links.length;
      plans.push(plan);
      planBySourceEntry.set(entry.id, plan);
      continue;
    }

    let slug = entry.slug;
    if (slug === "" || usedSlugs.has(slug) || RESERVED_SLUGS.has(slug.toLowerCase())) {
      slug = chooseSlug(entry.title, entry.author, usedSlugs);
    }
    usedSlugs.add(slug);

    const entryKey = workKey(entry.title, splitAuthors(entry.author));
    const sameTitle = (byTitle.get(workKey(entry.title, [])) ?? []).some(
      (book) => workKey(book.title, splitAuthors(book.author)) !== entryKey,
    );
    const status: EntryStatus = sameTitle ? "review" : "published";
    const values: EntryInsert = {
      slug,
      legacyId: entry.legacyId,
      status,
      kind: entry.kind,
      title: entry.title,
      author: entry.author,
      note: entry.note,
      topicId: entry.topicId,
      activities: entry.activities,
      sitting: entry.sitting,
      ownerPick: entry.ownerPick,
      cover: entry.cover,
      coverWidth: entry.coverWidth,
      coverHeight: entry.coverHeight,
      color: entry.color,
      addedOn: entry.addedOn,
    };
    const plan: NewPlan = {
      kind: "new",
      sourceEntryId: entry.id,
      slug,
      entry: values,
      links: [],
      pages: [],
    };
    for (const link of available) {
      plan.links.push({
        url: link.url,
        narrator: link.narrator,
        durationMinutes: link.durationMinutes,
        position: link.position,
        access: link.access,
        isSearch: link.isSearch,
        basis: link.basis,
      });
      finalLinkUrls.add(link.url);
    }
    newBooks++;
    newLinks += plan.links.length;
    plans.push(plan);
    planBySourceEntry.set(entry.id, plan);
  }

  for (const plan of plans) {
    if (plan.kind === "new" && !topicIds.has(plan.entry.topicId)) {
      throw new Error(`В цели нет темы: ${plan.entry.topicId}`);
    }
  }
  if (newLinks > 0 && !sourceIds.has("akniga")) {
    throw new Error("В цели нет источника akniga");
  }

  const globalPages: PlannedPage[] = [];
  let newPages = 0;
  for (const page of sourcePageRows) {
    if (targetPageUrls.has(page.url)) continue;
    let owner: BookPlan | undefined;
    let entryRef: PageEntryRef = { kind: "none" };
    if (page.entryId !== null) {
      owner = planBySourceEntry.get(page.entryId);
      if (!owner) continue;
      entryRef =
        owner.kind === "matched"
          ? { kind: "id", id: owner.targetEntryId }
          : { kind: "slug", slug: owner.slug };
    }
    if (page.outcome !== "skipped" && page.outcome !== "blocked" && !finalLinkUrls.has(page.url)) {
      continue;
    }
    const planned: PlannedPage = {
      url: page.url,
      outcome: page.outcome,
      reason: page.reason,
      entry: entryRef,
      checkedAt: page.checkedAt,
    };
    if (owner) owner.pages.push(planned);
    else globalPages.push(planned);
    newPages++;
  }

  const manifest: TransferManifest = { entryIds: [], linkIds: [], pageUrls: [] };
  if (dryRun) {
    return { newBooks, addedLinks, newLinks, newPages, manifest };
  }

  const batchSize = Math.max(1, Math.floor(options.batchSize ?? DEFAULT_BATCH_SIZE));
  const chunks: { plans: BookPlan[]; pages: PlannedPage[] }[] = [];
  for (const group of chunkBy(plans, batchSize)) {
    chunks.push({ plans: group, pages: group.flatMap((plan) => plan.pages) });
  }
  if (globalPages.length > 0) {
    if (chunks.length === 0) chunks.push({ plans: [], pages: [] });
    const base = Math.floor(globalPages.length / chunks.length);
    const extra = globalPages.length % chunks.length;
    let offset = 0;
    for (let index = 0; index < chunks.length; index++) {
      const size = base + (index < extra ? 1 : 0);
      const chunk = chunks[index];
      if (chunk) chunk.pages.push(...globalPages.slice(offset, offset + size));
      offset += size;
    }
  }

  for (const chunk of chunks) {
    if (chunk.plans.length === 0 && chunk.pages.length === 0) continue;
    const committed = await target.transaction(async (tx) => {
      const newIds = new Map<string, number>();
      const newRows = chunk.plans
        .filter((plan): plan is NewPlan => plan.kind === "new")
        .map((plan) => plan.entry);
      for (const rows of insertChunks(newRows, ENTRY_COLUMNS)) {
        const inserted = await tx
          .insert(entries)
          .values(rows)
          .returning({ id: entries.id, slug: entries.slug });
        for (const row of inserted) newIds.set(row.slug, row.id);
      }

      const linkRows: LinkInsert[] = [];
      const plannedLinkUrls: string[] = [];
      for (const plan of chunk.plans) {
        if (plan.links.length === 0) continue;
        const entryId =
          plan.kind === "matched"
            ? plan.targetEntryId
            : requireId(newIds, plan.slug, `книга «${plan.slug}»`);
        for (const link of plan.links) {
          linkRows.push({
            entryId,
            sourceId: "akniga",
            url: link.url,
            narrator: link.narrator,
            durationMinutes: link.durationMinutes,
            position: link.position,
            access: link.access,
            isSearch: link.isSearch,
            basis: link.basis,
          });
          plannedLinkUrls.push(link.url);
        }
      }
      const linkIdsByUrl = new Map<string, number>();
      for (const rows of insertChunks(linkRows, LINK_COLUMNS)) {
        const inserted = await tx
          .insert(links)
          .values(rows)
          .returning({ id: links.id, url: links.url });
        for (const row of inserted) linkIdsByUrl.set(row.url, row.id);
      }
      const batchLinkIds = plannedLinkUrls.map((url) =>
        requireId(linkIdsByUrl, url, `ссылка ${url}`),
      );

      const pageRows: PageInsert[] = [];
      const plannedPageUrls: string[] = [];
      for (const page of chunk.pages) {
        let entryId: number | null = null;
        if (page.entry.kind === "id") entryId = page.entry.id;
        else if (page.entry.kind === "slug") {
          entryId = requireId(newIds, page.entry.slug, `книга «${page.entry.slug}»`);
        }
        pageRows.push({
          url: page.url,
          outcome: page.outcome,
          reason: page.reason,
          entryId,
          checkedAt: page.checkedAt,
        });
        plannedPageUrls.push(page.url);
      }
      const insertedPageUrls = new Set<string>();
      for (const rows of insertChunks(pageRows, PAGE_COLUMNS)) {
        const inserted = await tx.insert(bookPages).values(rows).returning({ url: bookPages.url });
        for (const row of inserted) insertedPageUrls.add(row.url);
      }
      const batchPageUrls = plannedPageUrls.filter((url) => insertedPageUrls.has(url));

      return {
        entryIds: [...newIds.values()],
        linkIds: batchLinkIds,
        pageUrls: batchPageUrls,
      };
    });

    manifest.entryIds.push(...committed.entryIds);
    manifest.linkIds.push(...committed.linkIds);
    manifest.pageUrls.push(...committed.pageUrls);
    if (options.onBatch) {
      await options.onBatch({
        entryIds: [...committed.entryIds],
        linkIds: [...committed.linkIds],
        pageUrls: [...committed.pageUrls],
      });
    }
  }

  return { newBooks, addedLinks, newLinks, newPages, manifest };
}

/** Removes the rows listed in a transfer manifest, keeping entries that gained other rows since. */
export async function undoTransfer(target: Database, manifest: TransferManifest): Promise<void> {
  const entryIds = [...new Set(manifest.entryIds)];
  const linkIds = [...new Set(manifest.linkIds)];
  const pageUrls = [...new Set(manifest.pageUrls)];
  if (entryIds.length === 0 && linkIds.length === 0 && pageUrls.length === 0) return;

  await target.transaction(async (tx) => {
    for (const chunk of chunkBy(pageUrls, UNDO_CHUNK)) {
      await tx.delete(bookPages).where(inArray(bookPages.url, chunk));
    }
    for (const chunk of chunkBy(linkIds, UNDO_CHUNK)) {
      await tx.delete(links).where(inArray(links.id, chunk));
    }
    for (const chunk of chunkBy(entryIds, UNDO_CHUNK)) {
      const remainingLinks = await tx
        .selectDistinct({ entryId: links.entryId })
        .from(links)
        .where(inArray(links.entryId, chunk));
      const remainingPages = await tx
        .selectDistinct({ entryId: bookPages.entryId })
        .from(bookPages)
        .where(and(inArray(bookPages.entryId, chunk), isNotNull(bookPages.entryId)));
      const used = new Set<number>();
      for (const row of remainingLinks) used.add(row.entryId);
      for (const row of remainingPages) {
        if (row.entryId !== null) used.add(row.entryId);
      }
      const removable = chunk.filter((id) => !used.has(id));
      for (const ids of chunkBy(removable, UNDO_CHUNK)) {
        await tx.delete(entries).where(inArray(entries.id, ids));
      }
    }
  });
}
