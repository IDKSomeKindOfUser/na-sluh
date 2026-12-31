import { and, asc, count, eq, exists, gte, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import { byRecommended } from "@/home/recommend";
import type { Activity, HomeEntry, Kind, Sitting } from "@/home/types";
import { type CatalogFilters, PAGE_SIZE, searchTerms, TOPIC_THRESHOLD } from "./filters";
import { homeEntryColumns, mainLinksByEntry, toCover, toHomeEntries } from "./home-entries";
import { playableHereSql } from "./playable";

const SLUG_PATTERN = /^[a-z0-9-]{1,200}$/;

export interface CatalogPage {
  entries: HomeEntry[];
  /** How many records match, on all pages together. */
  total: number;
  /** The page actually returned, after clamping. */
  page: number;
  pages: number;
}

export interface TopicOption {
  id: string;
  name: string;
}

export interface EntryLink {
  url: string;
  /** The platform name. */
  source: string;
  paid: boolean;
  isSearch: boolean;
  narrator: string | null;
  durationMinutes: number | null;
}

export interface EntryDetail {
  id: number;
  slug: string;
  title: string;
  author: string;
  note: string | null;
  kind: Kind;
  /** The topic name, not its id. */
  topic: string;
  activities: Activity[];
  sitting: Sitting | null;
  ownerPick: boolean;
  cover: HomeEntry["cover"];
  color: string | null;
  /** True when the record can be listened to on the site. */
  playable?: true;
  /** Visible links only, main one first. Never empty. */
  links: EntryLink[];
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function visibleLinkExists(db: Database) {
  return exists(
    db
      .select({ found: sql`1` })
      .from(links)
      .where(and(eq(links.entryId, entries.id), isNull(links.hiddenAt))),
  );
}

export async function searchCatalog(db: Database, filters: CatalogFilters): Promise<CatalogPage> {
  const conditions = [eq(entries.status, "published"), visibleLinkExists(db)];
  if (filters.topic !== null) conditions.push(eq(entries.topicId, filters.topic));
  if (filters.kind !== null) conditions.push(eq(entries.kind, filters.kind));
  if (filters.sitting !== null) conditions.push(eq(entries.sitting, filters.sitting));
  if (filters.here === true) conditions.push(playableHereSql());

  for (const term of searchTerms(filters.query)) {
    const pattern = `%${escapeLike(term)}%`;
    conditions.push(sql`(
      translate(lower(${entries.title}), 'ё', 'е') like ${pattern} escape '\\'
      or translate(lower(${entries.author}), 'ё', 'е') like ${pattern} escape '\\'
    )`);
  }

  const where = and(...conditions);
  const requested = Math.max(1, filters.page);
  const rowsFor = (page: number) =>
    db
      .select(homeEntryColumns)
      .from(entries)
      .innerJoin(topics, eq(entries.topicId, topics.id))
      .where(where)
      .orderBy(
        sql`${entries.cover} is null`,
        sql`${entries.addedOn} desc nulls last`,
        asc(entries.id),
      )
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE);
  const [countRows, requestedRows] = await Promise.all([
    db.select({ total: count() }).from(entries).where(where),
    rowsFor(requested),
  ]);
  const total = countRows[0]?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requested, pages);
  if (total === 0) return { entries: [], total: 0, page, pages };

  const rows = page === requested ? requestedRows : await rowsFor(page);
  const mainLinks = await mainLinksByEntry(
    db,
    rows.map((row) => row.id),
  );
  return { entries: toHomeEntries(rows, mainLinks), total, page, pages };
}

export async function catalogTopics(db: Database, selected: string | null): Promise<TopicOption[]> {
  const visibleByTopic = db
    .select({
      topicId: entries.topicId,
      visible: count().as("visible"),
    })
    .from(entries)
    .where(and(eq(entries.status, "published"), visibleLinkExists(db)))
    .groupBy(entries.topicId)
    .as("visible_by_topic");

  const enough = gte(sql<number>`coalesce(${visibleByTopic.visible}, 0)`, TOPIC_THRESHOLD);
  const condition = selected === null ? enough : or(enough, eq(topics.id, selected));

  const rows = await db
    .select({ id: topics.id, name: topics.name })
    .from(topics)
    .leftJoin(visibleByTopic, eq(visibleByTopic.topicId, topics.id))
    .where(condition)
    .orderBy(asc(topics.position), asc(topics.id));

  return rows.map((row) => ({ id: row.id, name: row.name }));
}

export async function entryBySlug(db: Database, slug: string): Promise<EntryDetail | null> {
  // The address comes from outside: a zero byte in it would make the database throw.
  if (!SLUG_PATTERN.test(slug)) return null;
  const [row] = await db
    .select({ ...homeEntryColumns, ownerPick: entries.ownerPick })
    .from(entries)
    .innerJoin(topics, eq(entries.topicId, topics.id))
    .where(and(eq(entries.slug, slug), eq(entries.status, "published")))
    .limit(1);
  if (row === undefined) return null;

  const linkRows = await db
    .select({
      url: links.url,
      source: sources.name,
      access: links.access,
      isSearch: links.isSearch,
      narrator: links.narrator,
      durationMinutes: links.durationMinutes,
    })
    .from(links)
    .innerJoin(sources, eq(links.sourceId, sources.id))
    .where(and(eq(links.entryId, row.id), isNull(links.hiddenAt)))
    .orderBy(asc(links.position), asc(links.id));
  if (linkRows.length === 0) return null;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    author: row.author,
    note: row.note,
    kind: row.kind,
    topic: row.topic,
    activities: row.activities,
    sitting: row.sitting,
    ownerPick: row.ownerPick,
    cover: toCover(row.cover, row.coverWidth, row.coverHeight),
    color: row.color,
    ...(row.playable ? { playable: true as const } : {}),
    links: linkRows.map((link) => ({
      url: link.url,
      source: link.source,
      paid: link.access === "paid",
      isSearch: link.isSearch,
      narrator: link.narrator,
      durationMinutes: link.durationMinutes,
    })),
  };
}

function similarity(
  base: Pick<EntryDetail, "slug" | "topic" | "kind" | "activities">,
  entry: HomeEntry,
): number {
  let score = 0;
  if (entry.topic === base.topic) score += 4;
  if (entry.kind === base.kind) score += 2;
  if (entry.activities.some((activity) => base.activities.includes(activity))) score += 1;
  return score;
}

export function similarEntries(
  base: Pick<EntryDetail, "slug" | "topic" | "kind" | "activities">,
  all: HomeEntry[],
): HomeEntry[] {
  return all
    .filter((entry) => entry.slug !== base.slug)
    .map((entry) => ({ entry, score: similarity(base, entry) }))
    .sort((a, b) => b.score - a.score || byRecommended(a.entry, b.entry))
    .slice(0, 3)
    .map(({ entry }) => entry);
}

function activitiesOverlap(base: Activity[]) {
  if (base.length === 0) return sql`false`;
  const list = sql.join(
    base.map((activity) => sql`${activity}::activity`),
    sql`, `,
  );
  return sql`${entries.activities} && array[${list}]::activity[]`;
}

/** The same three records as similarEntries, chosen and ordered by the database. */
export async function similarTo(
  db: Database,
  base: Pick<EntryDetail, "slug" | "topic" | "kind" | "activities">,
): Promise<HomeEntry[]> {
  const score = sql`(
    (case when ${topics.name} = ${base.topic} then 4 else 0 end)
    + (case when ${entries.kind} = ${base.kind}::kind then 2 else 0 end)
    + (case when ${activitiesOverlap(base.activities)} then 1 else 0 end)
  )`;
  const rows = await db
    .select(homeEntryColumns)
    .from(entries)
    .innerJoin(topics, eq(entries.topicId, topics.id))
    .where(and(eq(entries.status, "published"), ne(entries.slug, base.slug), visibleLinkExists(db)))
    .orderBy(
      sql`${score} desc`,
      sql`${entries.cover} is null`,
      sql`${entries.addedOn} desc nulls last`,
      asc(entries.id),
    )
    .limit(3);
  if (rows.length === 0) return [];

  const mainLinks = await mainLinksByEntry(
    db,
    rows.map((row) => row.id),
  );
  return toHomeEntries(rows, mainLinks);
}

/** How many published records with a visible link the sitemap lists. */
export async function sitemapCount(db: Database): Promise<number> {
  const rows = await db
    .select({ total: count() })
    .from(entries)
    .where(and(eq(entries.status, "published"), visibleLinkExists(db)));
  return rows[0]?.total ?? 0;
}

/** Published records with a visible link, for the sitemap. */
export async function sitemapEntries(
  db: Database,
  range?: { limit: number; offset: number },
): Promise<string[]> {
  const selection = db
    .select({ slug: entries.slug })
    .from(entries)
    .where(and(eq(entries.status, "published"), visibleLinkExists(db)))
    .orderBy(asc(entries.id));
  const rows = range ? await selection.limit(range.limit).offset(range.offset) : await selection;
  return rows.map((row) => row.slug);
}

/** Old record titles to new addresses, for moving the marks of the old site. */
export async function legacySlugs(db: Database): Promise<Record<string, string>> {
  const rows = await db
    .select({ legacyId: entries.legacyId, slug: entries.slug })
    .from(entries)
    .where(
      and(eq(entries.status, "published"), isNotNull(entries.legacyId), visibleLinkExists(db)),
    );
  const pairs: [string, string][] = [];
  for (const row of rows) {
    if (row.legacyId !== null) pairs.push([row.legacyId, row.slug]);
  }
  return Object.fromEntries(pairs);
}
