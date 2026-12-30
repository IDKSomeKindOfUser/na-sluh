import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { closeDatabase, databaseTarget, isServerAddress, openDatabase } from "@/db/client";

test("база в памяти отвечает на запрос", async () => {
  const db = await openDatabase();
  const result = await db.execute(sql`select 1 as one`);
  expect(result.rows[0]).toEqual({ one: 1 });
  await closeDatabase(db);
});

test("без DATABASE_URL выбрана локальная папка, с адресом выбран сервер", () => {
  expect(databaseTarget({})).toBe(".data/pglite");
  expect(databaseTarget({ DATABASE_URL: "   " })).toBe(".data/pglite");
  expect(databaseTarget({ DATABASE_URL: " postgres://user@host/db " })).toBe(
    "postgres://user@host/db",
  );
  expect(isServerAddress("postgres://user@host/db")).toBe(true);
  expect(isServerAddress(".data/pglite")).toBe(false);
});
