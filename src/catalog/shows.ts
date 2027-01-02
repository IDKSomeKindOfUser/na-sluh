import { inArray } from "drizzle-orm";
import type { Database } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";

type NewEntry = typeof entries.$inferInsert;
type NewSource = typeof sources.$inferInsert;

/** A show from data/podcast-shows.json: one entry and one link to its page. */
export interface PodcastShow {
  slug: string;
  title: string;
  author: string;
  topicId: string;
  sitting: "short" | "hour" | "parts" | null;
  activities: NonNullable<NewEntry["activities"]>;
  feed: string;
  link: string;
  source: {
    id: string;
    name: string;
    host: string;
  };
}

/** A listed record without a feed of its own, such as a YouTube channel. */
export type ListedShow = Omit<PodcastShow, "feed"> & { kind?: "youtube" };

export interface AddedShows {
  added: number;
  skipped: string[];
}

type Action =
  | { kind: "already" }
  | { kind: "skip"; title: string }
  | { kind: "add"; show: ListedShow };

/**
 * Adds shows in one transaction. Known slugs and addresses are left exactly as they are,
 * so a hidden link stays hidden and a rejected entry stays rejected. Throws before
 * writing anything when the file has an unknown topic, a repeated slug or address,
 * or a source whose host does not match its link.
 */
export async function addShows(db: Database, shows: ListedShow[]): Promise<AddedShows> {
  if (shows.length === 0) return { added: 0, skipped: [] };

  return db.transaction(async (tx) => {
    const knownTopics = new Set(
      (await tx.select({ id: topics.id }).from(topics)).map((row) => row.id),
    );
    const seenSlugs = new Map<string, string>();
    const seenLinks = new Map<string, string>();
    const sourceHostById = new Map<string, string>();
    const sourceIdByHost = new Map<string, string>();

    for (const show of shows) {
      const { title } = show;
      if (!knownTopics.has(show.topicId)) {
        throw new Error(`"${title}": unknown topic "${show.topicId}"`);
      }
      const firstBySlug = seenSlugs.get(show.slug);
      if (firstBySlug !== undefined) {
        throw new Error(`"${title}": slug "${show.slug}" is repeated (first "${firstBySlug}")`);
      }
      seenSlugs.set(show.slug, title);
      const firstByLink = seenLinks.get(show.link);
      if (firstByLink !== undefined) {
        throw new Error(`"${title}": link "${show.link}" is repeated (first "${firstByLink}")`);
      }
      seenLinks.set(show.link, title);

      const previousHost = sourceHostById.get(show.source.id);
      if (previousHost !== undefined && previousHost !== show.source.host) {
        throw new Error(
          `"${title}": source "${show.source.id}" has two hosts: "${previousHost}" and "${show.source.host}"`,
        );
      }
      sourceHostById.set(show.source.id, show.source.host);
      const previousId = sourceIdByHost.get(show.source.host);
      if (previousId !== undefined && previousId !== show.source.id) {
        throw new Error(
          `"${title}": source host "${show.source.host}" already belongs to "${previousId}"`,
        );
      }
      sourceIdByHost.set(show.source.host, show.source.id);

      let host: string;
      try {
        host = new URL(show.link).host;
      } catch {
        throw new Error(`"${title}": broken link "${show.link}"`);
      }
      if (host !== show.source.host && !host.endsWith(`.${show.source.host}`)) {
        throw new Error(`"${title}": host "${host}" does not belong to "${show.source.host}"`);
      }
    }

    const existingEntries = await tx
      .select({ id: entries.id, slug: entries.slug })
      .from(entries)
      .where(
        inArray(
          entries.slug,
          shows.map((show) => show.slug),
        ),
      );
    const entryBySlug = new Map(existingEntries.map((row) => [row.slug, row]));
    const existingLinks = await tx
      .select({ id: links.id, entryId: links.entryId, url: links.url })
      .from(links)
      .where(
        inArray(
          links.url,
          shows.map((show) => show.link),
        ),
      );
    const linkByUrl = new Map(existingLinks.map((row) => [row.url, row]));

    const actions: Action[] = [];
    for (const show of shows) {
      const entry = entryBySlug.get(show.slug);
      const link = linkByUrl.get(show.link);
      if (entry !== undefined && link !== undefined && link.entryId === entry.id) {
        actions.push({ kind: "already" });
      } else if (entry !== undefined || link !== undefined) {
        actions.push({ kind: "skip", title: show.title });
      } else {
        actions.push({ kind: "add", show });
      }
    }

    const existingSources = await tx.select().from(sources);
    const sourceById = new Map(existingSources.map((row) => [row.id, row]));
    const sourceByHost = new Map(existingSources.map((row) => [row.host, row]));
    const newSources = new Map<string, NewSource>();
    const sourceIdBySlug = new Map<string, string>();

    for (const action of actions) {
      if (action.kind !== "add") continue;
      const { show } = action;
      const { source } = show;
      const exact = sourceByHost.get(source.host);
      if (exact !== undefined) {
        const sameId = sourceById.get(source.id);
        if (sameId !== undefined && sameId.id !== exact.id) {
          throw new Error(
            `"${show.title}": source "${source.id}" already has host "${sameId.host}", not "${source.host}"`,
          );
        }
        sourceIdBySlug.set(show.slug, exact.id);
        continue;
      }
      const related =
        existingSources.find((row) => row.host.endsWith(`.${source.host}`)) ??
        existingSources.find((row) => source.host.endsWith(`.${row.host}`));
      if (related !== undefined) {
        const sameId = sourceById.get(source.id);
        if (sameId !== undefined && sameId.id !== related.id) {
          throw new Error(
            `"${show.title}": source "${source.id}" already has host "${sameId.host}", not "${source.host}"`,
          );
        }
        sourceIdBySlug.set(show.slug, related.id);
        continue;
      }
      const sameId = sourceById.get(source.id);
      if (sameId !== undefined) {
        throw new Error(
          `"${show.title}": source "${source.id}" already has host "${sameId.host}", not "${source.host}"`,
        );
      }
      const planned = newSources.get(source.id);
      if (planned !== undefined) {
        if (planned.host !== source.host) {
          throw new Error(
            `"${show.title}": source "${source.id}" has two hosts: "${planned.host}" and "${source.host}"`,
          );
        }
      } else {
        newSources.set(source.id, { id: source.id, name: source.name, host: source.host });
      }
      sourceIdBySlug.set(show.slug, source.id);
    }

    if (newSources.size > 0) {
      await tx.insert(sources).values([...newSources.values()]);
    }

    const toAdd = actions.flatMap((action) => (action.kind === "add" ? [action.show] : []));
    if (toAdd.length > 0) {
      const inserted = await tx
        .insert(entries)
        .values(
          toAdd.map((show) => ({
            slug: show.slug,
            legacyId: null,
            status: "published" as const,
            kind: show.kind ?? ("podcast" as const),
            title: show.title,
            author: show.author,
            note: null,
            topicId: show.topicId,
            activities: show.activities,
            sitting: show.sitting,
            ownerPick: false,
            cover: null,
            coverWidth: null,
            coverHeight: null,
            color: null,
            addedOn: null,
          })),
        )
        .returning({ id: entries.id, slug: entries.slug });
      const idBySlug = new Map(inserted.map((row) => [row.slug, row.id]));
      const linkRows = toAdd.map((show) => {
        const entryId = idBySlug.get(show.slug);
        const sourceId = sourceIdBySlug.get(show.slug);
        if (entryId === undefined || sourceId === undefined) {
          throw new Error(`"${show.title}": new entry was not saved`);
        }
        return {
          entryId,
          sourceId,
          url: show.link,
          narrator: null,
          durationMinutes: null,
          position: 0,
          access: "free" as const,
          isSearch: false,
          basis: "author" as const,
          hiddenAt: null,
          hiddenReason: null,
        };
      });
      await tx.insert(links).values(linkRows);
    }

    const skipped = actions.flatMap((action) => (action.kind === "skip" ? [action.title] : []));
    return { added: toAdd.length, skipped };
  });
}
