import { and, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";
import { slugify } from "./slug";

/** One record of the old site, as it stands in data/legacy-items.json. */
export interface LegacyItem {
  /** Topic: games, film, ai, sci, hist, biz, fic. */
  c: string;
  /** Kind: pod, yt, book, drama. */
  k: string;
  /** Sitting: s, h, l. */
  l: string;
  /** Title. Old marks in the browser use it as the key. */
  t: string;
  by: string;
  n: string;
  /** Activities. */
  a: string[];
  /** The main address. */
  u: string;
  /** The same show on YouTube. */
  y?: string;
  /** Path on akniga.org. */
  ag?: string;
  /** Path on knigavuhe.org. */
  kv?: string;
  /** Address on Litres. */
  lt?: string;
  /** 1 when the main address opens search results. */
  s?: number;
  /** 1 when the main address needs payment or a subscription. */
  p?: number;
  /** 1 for plot retellings. Not moved. */
  r?: number;
  /** The day it was added. */
  d?: string;
  /** Cover file name without the extension. */
  img?: string;
}

export interface CoverFacts {
  width: number;
  height: number;
  color: string;
}

/** What the page of a recording says about it. */
export interface LinkFacts {
  narrator?: string;
  durationMinutes?: number;
  /** Evidence on the page itself. It wins over the usual basis of the platform. */
  basis?: NonNullable<typeof links.$inferInsert.basis>;
  /** Why the link must not be shown, for example a page that no longer opens. */
  hiddenReason?: string;
}

export interface LegacyData {
  items: LegacyItem[];
  /** By cover file name without the extension. */
  covers: Record<string, CoverFacts>;
  /** By address. */
  linkFacts: Record<string, LinkFacts>;
}

export type NewEntry = typeof entries.$inferInsert;
export type NewLink = Omit<typeof links.$inferInsert, "entryId">;

export interface PreparedEntry {
  entry: NewEntry;
  links: NewLink[];
}

export const TOPIC_ROWS = [
  { id: "games", name: "Игры", position: 0 },
  { id: "film", name: "Кино", position: 1 },
  { id: "ai", name: "AI", position: 2 },
  { id: "sci", name: "Наука", position: 3 },
  { id: "hist", name: "История", position: 4 },
  { id: "biz", name: "Бизнес", position: 5 },
  { id: "fic", name: "Художка", position: 6 },
  { id: "detective", name: "Детективы", position: 7 },
  { id: "fantasy", name: "Фантастика и фэнтези", position: 8 },
  { id: "classic", name: "Классика", position: 9 },
  { id: "psychology", name: "Психология", position: 10 },
  { id: "health", name: "Здоровье", position: 11 },
  { id: "travel", name: "Путешествия", position: 12 },
  { id: "languages", name: "Языки", position: 13 },
  { id: "kids", name: "Детское", position: 14 },
  { id: "culture", name: "Культура", position: 15 },
];

export const SOURCE_ROWS = [
  { id: "yandex-books", name: "Яндекс Книги", host: "books.yandex.ru" },
  { id: "yandex-music", name: "Яндекс Музыка", host: "music.yandex.ru" },
  { id: "youtube", name: "YouTube", host: "www.youtube.com" },
  { id: "akniga", name: "akniga", host: "akniga.org" },
  { id: "knigavuhe", name: "knigavuhe", host: "knigavuhe.org" },
  { id: "litres", name: "Литрес", host: "www.litres.ru" },
];

const TOPIC_IDS = new Set(TOPIC_ROWS.map((row) => row.id));

const KIND_BY_CODE: Record<string, NonNullable<NewEntry["kind"]>> = {
  pod: "podcast",
  yt: "youtube",
  book: "audiobook",
  drama: "audio_drama",
};

const SITTING_BY_CODE: Record<string, NonNullable<NewEntry["sitting"]>> = {
  s: "short",
  h: "hour",
  l: "parts",
};

const ACTIVITY_BY_CODE: Record<string, "train" | "cook" | "clean" | "work" | "sleep"> = {
  train: "train",
  cook: "cook",
  clean: "clean",
  work: "work",
  sleep: "sleep",
};

const SOURCE_BY_HOST: Record<string, string> = Object.fromEntries(
  SOURCE_ROWS.map((row) => [row.host, row.id]),
);

/** A link with basis null is hidden unless the facts on its page prove the rights. */
const BASIS_BY_SOURCE: Record<string, NonNullable<NewLink["basis"]> | null> = {
  "yandex-books": "official_platform",
  "yandex-music": "official_platform",
  youtube: "official_platform",
  akniga: "platform_rules",
  knigavuhe: null,
  litres: "official_platform",
};

const HIDDEN_KNIGAVUHE_REASON = "Права на страницу не подтверждены";

/** Turns old records into rows. Throws, naming the record, when a value is unknown or missing. */
export function prepareLegacy(data: LegacyData): PreparedEntry[] {
  const slugs = new Set<string>();
  const linkOwners = new Map<string, string>();
  const usedFacts = new Set<string>();
  const result: PreparedEntry[] = [];

  for (const item of data.items) {
    const title = item.t;
    if (!TOPIC_IDS.has(item.c)) {
      throw new Error(`"${title}": unknown topic "${item.c}"`);
    }
    const kind = KIND_BY_CODE[item.k];
    if (kind === undefined) throw new Error(`"${title}": unknown kind "${item.k}"`);
    const sittingCode = SITTING_BY_CODE[item.l];
    if (sittingCode === undefined) throw new Error(`"${title}": unknown sitting "${item.l}"`);
    const activities: ("train" | "cook" | "clean" | "work" | "sleep")[] = [];
    for (const code of item.a) {
      const activity = ACTIVITY_BY_CODE[code];
      if (activity === undefined) {
        throw new Error(`"${title}": unknown activity "${code}"`);
      }
      activities.push(activity);
    }

    let cover: string | null = null;
    let coverWidth: number | null = null;
    let coverHeight: number | null = null;
    let color: string | null = null;
    if (item.img !== undefined) {
      const facts = data.covers[item.img];
      if (facts === undefined) throw new Error(`"${title}": unknown cover "${item.img}"`);
      cover = item.img;
      coverWidth = facts.width;
      coverHeight = facts.height;
      color = facts.color;
    }

    let slug = slugify(title);
    if (slugs.has(slug)) {
      slug = slugify(`${title} ${item.by}`);
      if (slugs.has(slug)) throw new Error(`"${title}": slug "${slug}" is taken`);
    }
    slugs.add(slug);

    const candidates: { url: string; isMain: boolean }[] = [{ url: item.u, isMain: true }];
    if (item.y) candidates.push({ url: item.y, isMain: false });
    if (item.ag) candidates.push({ url: `https://akniga.org/${item.ag}`, isMain: false });
    if (item.kv) {
      candidates.push({ url: `https://knigavuhe.org/book/${item.kv}/`, isMain: false });
    }
    if (item.lt) candidates.push({ url: item.lt, isMain: false });

    const seenUrls = new Set<string>();
    const preparedLinks: NewLink[] = [];
    for (const { url, isMain } of candidates) {
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      const owner = linkOwners.get(url);
      if (owner !== undefined) {
        throw new Error(`"${title}": link "${url}" already belongs to "${owner}"`);
      }
      linkOwners.set(url, title);

      let host: string;
      try {
        host = new URL(url).host;
      } catch {
        throw new Error(`"${title}": broken link "${url}"`);
      }
      const sourceId = SOURCE_BY_HOST[host];
      if (sourceId === undefined) {
        throw new Error(`"${title}": unknown host "${host}" in "${url}"`);
      }

      const facts = data.linkFacts[url];
      if (facts !== undefined) usedFacts.add(url);
      const basis = facts?.basis ?? BASIS_BY_SOURCE[sourceId] ?? null;
      const factReason = facts?.hiddenReason ?? null;
      const hidden = factReason !== null || (sourceId === "knigavuhe" && !facts?.basis);
      const paid = sourceId === "yandex-books" || sourceId === "litres" || (isMain && item.p === 1);
      preparedLinks.push({
        sourceId,
        url,
        narrator: facts?.narrator ?? null,
        durationMinutes: facts?.durationMinutes ?? null,
        position: preparedLinks.length,
        access: paid ? "paid" : "free",
        isSearch: isMain && item.s === 1,
        basis,
        hiddenAt: hidden ? new Date() : null,
        hiddenReason: hidden ? (factReason ?? HIDDEN_KNIGAVUHE_REASON) : null,
      });
    }

    let sitting = sittingCode;
    if (item.k === "book" && item.l === "s") {
      const isCollection = title.startsWith("Рассказы") || title === "Ночная смена";
      const firstVisible = preparedLinks.find((link) => link.hiddenAt === null);
      if (!isCollection && firstVisible && (firstVisible.durationMinutes ?? 0) > 120) {
        sitting = "parts";
      }
    }

    const status = preparedLinks.some((link) => link.hiddenAt === null) ? "published" : "review";
    result.push({
      entry: {
        legacyId: title,
        slug,
        status,
        kind,
        title,
        author: item.by,
        note: item.n,
        topicId: item.c,
        activities,
        sitting,
        ownerPick: true,
        cover,
        coverWidth,
        coverHeight,
        color,
        addedOn: item.d ?? null,
      },
      links: preparedLinks,
    });
  }

  for (const url of Object.keys(data.linkFacts)) {
    if (!usedFacts.has(url)) throw new Error(`Unknown link facts address "${url}"`);
  }
  return result;
}

/** Writes the old records in one transaction. A second run adds nothing. */
export async function importLegacy(
  db: Database,
  data: LegacyData,
): Promise<{ entries: number; links: number }> {
  const prepared = prepareLegacy(data);
  const linkCount = prepared.reduce((sum, record) => sum + record.links.length, 0);

  await db.transaction(async (tx) => {
    await tx
      .insert(topics)
      .values(TOPIC_ROWS)
      .onConflictDoUpdate({
        target: topics.id,
        set: {
          name: sql`excluded.name`,
          position: sql`excluded.position`,
        },
      });

    await tx
      .insert(sources)
      .values(SOURCE_ROWS)
      .onConflictDoUpdate({
        target: sources.id,
        set: {
          name: sql`excluded.name`,
          host: sql`excluded.host`,
        },
      });

    const insertedEntries = await tx
      .insert(entries)
      .values(prepared.map((record) => record.entry))
      .onConflictDoUpdate({
        target: entries.legacyId,
        set: {
          author: sql`excluded.author`,
          note: sql`excluded.note`,
          kind: sql`excluded.kind`,
          topicId: sql`excluded.topic_id`,
          activities: sql`excluded.activities`,
          sitting: sql`excluded.sitting`,
          cover: sql`excluded.cover`,
          coverWidth: sql`excluded.cover_width`,
          coverHeight: sql`excluded.cover_height`,
          color: sql`excluded.color`,
          addedOn: sql`excluded.added_on`,
        },
      })
      .returning({ id: entries.id, legacyId: entries.legacyId });

    const idByLegacy = new Map<string, number>();
    for (const row of insertedEntries) {
      if (row.legacyId !== null) idByLegacy.set(row.legacyId, row.id);
    }

    const linkRows = prepared.flatMap((record) => {
      const legacyId = record.entry.legacyId;
      const entryId = typeof legacyId === "string" ? idByLegacy.get(legacyId) : undefined;
      if (entryId === undefined) throw new Error(`Saved entry "${legacyId}" has no id`);
      return record.links.map((link) => ({ ...link, entryId }));
    });

    if (linkRows.length > 0) {
      const written = await tx
        .insert(links)
        .values(linkRows)
        .onConflictDoUpdate({
          target: links.url,
          set: {
            sourceId: sql`excluded.source_id`,
            position: sql`excluded.position`,
            access: sql`excluded.access`,
            isSearch: sql`excluded.is_search`,
            narrator: sql`excluded.narrator`,
            durationMinutes: sql`excluded.duration_minutes`,
          },
          // A link that already belongs to another entry stays exactly as it is.
          setWhere: sql`${links.entryId} = excluded.entry_id`,
        })
        .returning({ url: links.url });

      // An entry that did not get its link may have nothing to listen to.
      const writtenUrls = new Set(written.map((row) => row.url));
      const missed = linkRows.filter((row) => !writtenUrls.has(row.url)).map((row) => row.entryId);
      if (missed.length > 0) {
        const visible = tx
          .select({ id: links.id })
          .from(links)
          .where(and(eq(links.entryId, entries.id), isNull(links.hiddenAt)));
        await tx
          .update(entries)
          .set({ status: "review" })
          .where(
            and(inArray(entries.id, missed), eq(entries.status, "published"), notExists(visible)),
          );
      }
    }
  });

  return { entries: prepared.length, links: linkCount };
}
