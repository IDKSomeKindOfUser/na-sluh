import { afterAll, beforeAll, expect, test } from "vitest";
import { entryBySlug } from "@/catalog/queries";
import { closeDatabase, type Database, openDatabase } from "@/db/client";

let db: Database;

beforeAll(async () => {
  db = await openDatabase();
});

afterAll(async () => {
  await closeDatabase(db);
});

test("an address the database would reject is just an unknown record", async () => {
  for (const slug of ["\u0000", "a\u0000b", "a b", "Ё", "a".repeat(5000)]) {
    await expect(entryBySlug(db, slug)).resolves.toBeNull();
  }
});
