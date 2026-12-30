import { expect, test } from "vitest";
import { homeEntries, publishedEntries } from "@/catalog/home-entries";
import { closeDatabase, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";

test("книга без занятий из сбора не на главной, но есть в «Отложенном» и «Похожем»", async () => {
  const db = await openDatabase();
  try {
    await db.insert(topics).values({ id: "fic", name: "Художка", position: 1 });
    await db.insert(sources).values({ id: "akniga", name: "akniga", host: "akniga.org" });
    const rows = await db
      .insert(entries)
      .values(
        [
          { slug: "podborka", title: "Из подборки", activities: ["cook" as const] },
          { slug: "iz-sbora", title: "Из сбора", activities: [] },
        ].map((row) => ({
          ...row,
          status: "published" as const,
          kind: "audiobook" as const,
          author: "Автор",
          topicId: "fic",
          sitting: "parts" as const,
        })),
      )
      .returning({ id: entries.id });
    await db.insert(links).values(
      rows.map((row) => ({
        entryId: row.id,
        sourceId: "akniga",
        url: `https://akniga.org/kniga-${row.id}`,
        position: 0,
        access: "free" as const,
        basis: "platform_rules" as const,
      })),
    );
    expect((await homeEntries(db)).map((entry) => entry.title)).toEqual(["Из подборки"]);
    expect((await publishedEntries(db)).map((entry) => entry.title)).toEqual([
      "Из подборки",
      "Из сбора",
    ]);
  } finally {
    await closeDatabase(db);
  }
});
