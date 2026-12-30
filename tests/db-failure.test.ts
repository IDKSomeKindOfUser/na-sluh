import { expect, test, vi } from "vitest";
import { openDatabase } from "@/db/client";

const opened = vi.hoisted(() => [] as { $client: { closed: boolean } }[]);

vi.mock("drizzle-orm/pglite/migrator", () => ({
  migrate: (db: { $client: { closed: boolean } }) => {
    opened.push(db);
    return Promise.reject(new Error("миграция не прошла"));
  },
}));

test("упавшая миграция закрывает базу и отдаёт свою ошибку", async () => {
  await expect(openDatabase()).rejects.toThrow("миграция не прошла");
  expect(opened[0]?.$client.closed).toBe(true);
});
