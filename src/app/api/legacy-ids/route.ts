import { connection } from "next/server";
import { legacySlugs } from "@/catalog/queries";
import { sharedDatabase } from "@/db/client";

export async function GET(): Promise<Response> {
  await connection();
  try {
    const slugs = await legacySlugs(await sharedDatabase());
    return Response.json(slugs);
  } catch {
    return new Response(null, { status: 500 });
  }
}
