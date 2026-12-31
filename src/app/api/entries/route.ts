import { connection } from "next/server";
import { entriesBySlugs } from "@/catalog/home-entries";
import { sharedDatabase } from "@/db/client";

const MAX_SLUGS = 500;
/** 500 адресов занимают заметно меньше; большее тело не разбирается. */
const MAX_BODY_CHARS = 128 * 1024;
const NO_STORE = { "Cache-Control": "no-store" };

function badRequest(): Response {
  return Response.json(
    { error: "Нужен список адресов записей" },
    { status: 400, headers: NO_STORE },
  );
}

function isSlugList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_SLUGS &&
    value.every((slug) => typeof slug === "string")
  );
}

export async function POST(request: Request): Promise<Response> {
  await connection();
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return badRequest();
    body = JSON.parse(text);
  } catch {
    return badRequest();
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return badRequest();
  const slugs = (body as { slugs?: unknown }).slugs;
  if (!isSlugList(slugs)) return badRequest();

  try {
    const entries = await entriesBySlugs(await sharedDatabase(), slugs);
    return Response.json({ entries }, { headers: NO_STORE });
  } catch {
    return Response.json(
      { error: "Не получилось загрузить записи" },
      { status: 500, headers: NO_STORE },
    );
  }
}
