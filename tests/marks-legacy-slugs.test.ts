import { expect, test } from "vitest";
import { legacySlugs } from "@/catalog/queries";
import { closeDatabase, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";

test("старые названия ведут только к опубликованным записям с видимой ссылкой", async () => {
  const db = await openDatabase();
  try {
    await db.insert(topics).values({ id: "books", name: "Книги", position: 1 });
    await db.insert(sources).values({ id: "radio", name: "Радио", host: "radio.example" });
    const record = {
      status: "published",
      topicId: "books",
      title: "Новое название",
      author: "Автор",
      kind: "audiobook",
      activities: [],
    } satisfies Partial<typeof entries.$inferInsert>;
    const rows = await db
      .insert(entries)
      .values([
        { ...record, slug: "tree", legacyId: "Ёлка" },
        { ...record, slug: "special", title: "constructor", legacyId: "constructor" },
        { ...record, slug: "review", legacyId: "Проверка", status: "review" },
        { ...record, slug: "rejected", legacyId: "Отклонено", status: "rejected" },
        { ...record, slug: "hidden", legacyId: "Скрыто" },
        { ...record, slug: "unlinked", legacyId: "Без ссылки" },
        { ...record, slug: "new", legacyId: null },
      ])
      .returning({ id: entries.id, slug: entries.slug });
    const free = { access: "free", basis: "author", sourceId: "radio" } as const;
    const hidden = { hiddenAt: new Date("2025-01-01"), hiddenReason: "Снято" };
    await db.insert(links).values([
      ...rows
        .filter(({ slug }) => slug !== "unlinked")
        .map(({ id, slug }) => ({
          ...free,
          entryId: id,
          position: 1,
          url: `https://radio.example/${slug}`,
          ...(slug === "hidden" || slug === "tree" ? hidden : {}),
        })),
      ...rows
        .filter(({ slug }) => slug === "tree")
        .flatMap(({ id }) =>
          [2, 3].map((position) => ({
            ...free,
            entryId: id,
            position,
            url: `https://radio.example/tree-${position}`,
          })),
        ),
    ]);

    const slugs = await legacySlugs(db);
    expect(Object.hasOwn(slugs, "constructor")).toBe(true);
    expect(slugs).toEqual({ Ёлка: "tree", constructor: "special" });
  } finally {
    await closeDatabase(db);
  }
});
