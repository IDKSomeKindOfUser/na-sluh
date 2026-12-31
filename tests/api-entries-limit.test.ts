import { expect, test, vi } from "vitest";

const opened = vi.hoisted(() => vi.fn());

vi.mock("@/db/client", () => ({
  sharedDatabase: async () => {
    opened();
    throw new Error("база не нужна");
  },
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});

test("POST /api/entries отклоняет слишком большое тело до разбора и без базы", async () => {
  const { POST } = await import("@/app/api/entries/route");
  const response = await POST(
    new Request("http://localhost/api/entries", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slugs: ["a"], extra: "x".repeat(200_000) }),
    }),
  );

  expect(response.status).toBe(400);
  expect(opened).not.toHaveBeenCalled();
});
