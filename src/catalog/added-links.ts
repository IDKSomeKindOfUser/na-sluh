import { and, eq, max } from "drizzle-orm";
import type { Database } from "@/db/client";
import { entries, links, sources } from "@/db/schema";

type NewLink = typeof links.$inferInsert;

/** Places to listen that the old site did not have, see data/added-links.json. */
export interface AddedLinks {
  sources: (typeof sources.$inferInsert)[];
  links: {
    /** Title on the old site. */
    entry: string;
    sourceId: string;
    url: string;
    narrator?: string;
    durationMinutes?: number;
    access: NonNullable<NewLink["access"]>;
    basis: NonNullable<NewLink["basis"]>;
  }[];
}

/**
 * Adds the links in one transaction. A known address is left exactly as it is,
 * so a hidden link stays hidden. An entry on review is published by its first new link.
 */
export async function addLinks(db: Database, data: AddedLinks): Promise<{ added: number }> {
  return db.transaction(async (tx) => {
    if (data.sources.length > 0) {
      await tx.insert(sources).values(data.sources).onConflictDoNothing();
    }
    const hosts = new Map(
      (await tx.select().from(sources)).map((source) => [source.id, source.host]),
    );

    let added = 0;
    for (const { entry: title, ...link } of data.links) {
      const host = new URL(link.url).host;
      if (hosts.get(link.sourceId) !== host) {
        throw new Error(`"${title}": host "${host}" does not belong to "${link.sourceId}"`);
      }
      const [entry] = await tx
        .select({ id: entries.id })
        .from(entries)
        .where(eq(entries.legacyId, title));
      if (entry === undefined) throw new Error(`"${title}": no such entry`);

      const [last] = await tx
        .select({ position: max(links.position) })
        .from(links)
        .where(eq(links.entryId, entry.id));
      const inserted = await tx
        .insert(links)
        .values({ ...link, entryId: entry.id, position: (last?.position ?? -1) + 1 })
        .onConflictDoNothing({ target: links.url })
        .returning({ id: links.id });
      if (inserted.length === 0) continue;

      added += 1;
      await tx
        .update(entries)
        .set({ status: "published" })
        .where(and(eq(entries.id, entry.id), eq(entries.status, "review")));
    }
    return { added };
  });
}
