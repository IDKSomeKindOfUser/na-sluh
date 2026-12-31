import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import type { ReviewReason } from "../podcasts/plan";

export const kindEnum = pgEnum("kind", ["podcast", "youtube", "audiobook", "audio_drama"]);
/** What the hands are busy with. The site draws one key for each value. */
export const activityEnum = pgEnum("activity", ["train", "cook", "clean", "work", "sleep"]);
/** How much free time one sitting needs. It says nothing about the length of the recording. */
export const sittingEnum = pgEnum("sitting", ["short", "hour", "parts"]);
export const entryStatusEnum = pgEnum("entry_status", ["published", "review", "rejected"]);
export const accessEnum = pgEnum("access", ["free", "paid"]);
/** Why the catalogue may link to the recording. */
export const linkBasisEnum = pgEnum("link_basis", [
  "official_platform",
  "author",
  "rightsholder",
  "free_license",
  "public_domain",
  /** The platform itself takes uploads only with permission and removes them on complaint. */
  "platform_rules",
  /** The page names no permission. The owner knows that and keeps the link. */
  "owner_decision",
]);

export const topics = pgTable("topics", {
  id: text().primaryKey(),
  name: text().notNull().unique(),
  position: integer().notNull(),
});

/** A platform the links lead to. */
export const sources = pgTable("sources", {
  id: text().primaryKey(),
  name: text().notNull(),
  host: text().notNull().unique(),
});

export const entries = pgTable(
  "entries",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    /** The page address. It never changes after the first save. */
    slug: text().notNull().unique(),
    /** The key old marks use in localStorage. Empty for entries added after the move. */
    legacyId: text("legacy_id").unique(),
    status: entryStatusEnum().notNull().default("review"),
    kind: kindEnum().notNull(),
    title: text().notNull(),
    author: text().notNull(),
    note: text(),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    activities: activityEnum().array().notNull(),
    sitting: sittingEnum(),
    ownerPick: boolean("owner_pick").notNull().default(false),
    /** A file in covers/ without the extension. The cover columns are filled together or not at all. */
    cover: text(),
    coverWidth: integer("cover_width"),
    coverHeight: integer("cover_height"),
    color: text(),
    /** The day the owner added it. Empty for the first entries, nobody wrote it down. */
    addedOn: date("added_on"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("entries_status_topic").on(table.status, table.topicId),
    index("entries_catalog_order")
      .on(sql`(${table.cover} is null)`, table.addedOn.desc().nullsLast(), table.id)
      .where(sql`status = 'published'`),
    index("entries_title_trgm").using(
      "gin",
      sql`translate(lower(${table.title}), 'ё', 'е') gin_trgm_ops`,
    ),
    index("entries_author_trgm").using(
      "gin",
      sql`translate(lower(${table.author}), 'ё', 'е') gin_trgm_ops`,
    ),
    check("entries_color_hex", sql`${table.color} ~ '^#[0-9a-f]{6}$'`),
    check(
      "entries_cover_complete",
      sql`num_nulls(${table.cover}, ${table.coverWidth}, ${table.coverHeight}, ${table.color}) in (0, 4)`,
    ),
  ],
);

export const links = pgTable(
  "links",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    entryId: integer("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => sources.id),
    url: text().notNull(),
    /** Platforms carry different recordings of one book, so the narrator and length live here. */
    narrator: text(),
    /** The length of the whole recording. Empty when its page does not say, and for shows. */
    durationMinutes: integer("duration_minutes"),
    /** The first link that is not hidden is the main button. */
    position: integer().notNull(),
    access: accessEnum().notNull(),
    /** True when the address opens search results instead of the recording. */
    isSearch: boolean("is_search").notNull().default(false),
    basis: linkBasisEnum(),
    /**
     * A hidden link stays in the table, so the collector meets its address again
     * and does not bring the link back.
     */
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    hiddenReason: text("hidden_reason"),
  },
  (table) => [
    unique("links_url").on(table.url),
    index("links_entry").on(table.entryId, table.position),
    index("links_visible_entry").on(table.entryId).where(sql`hidden_at is null`),
    check("links_duration_positive", sql`${table.durationMinutes} > 0`),
    check("links_https", sql`${table.url} like 'https://%'`),
    check(
      "links_basis_or_hidden",
      sql`${table.basis} is not null or ${table.hiddenAt} is not null`,
    ),
    check(
      "links_hidden_reason",
      sql`(${table.hiddenAt} is null) = (${table.hiddenReason} is null)`,
    ),
  ],
);

/** One episode of a podcast, as its open feed names it. Descriptions and covers are not stored. */
export const episodes = pgTable(
  "episodes",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    entryId: integer("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    /** Identity inside the show. A rejected episode keeps it, so the collector never adds it again. */
    key: text().notNull(),
    title: text().notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    durationSeconds: integer("duration_seconds"),
    url: text().notNull(),
    audioUrl: text("audio_url"),
    status: entryStatusEnum().notNull(),
    /** Why it waits for the owner. It stays after the decision. */
    reason: text().$type<ReviewReason>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("episodes_key").on(table.entryId, table.key),
    index("episodes_entry_date").on(table.entryId, table.status, table.publishedAt),
    check("episodes_https", sql`${table.url} like 'https://%'`),
    check("episodes_audio_url_https", sql`${table.audioUrl} like 'https://%'`),
    check("episodes_duration_positive", sql`${table.durationSeconds} > 0`),
  ],
);

export type BookPageOutcome = "added" | "review" | "linked" | "skipped" | "blocked";

/** Recording pages of akniga the collector has already decided about. It never reads them again. */
export const bookPages = pgTable("book_pages", {
  url: text().primaryKey(),
  outcome: text().$type<BookPageOutcome>().notNull(),
  /** Why the page was skipped, blocked or waits for the owner. */
  reason: text(),
  entryId: integer("entry_id").references(() => entries.id, { onDelete: "set null" }),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});
