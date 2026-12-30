import { connection } from "next/server";
import { legacySlugs } from "@/catalog/queries";
import { sharedDatabase } from "@/db/client";

export async function GET(): Promise<Response> {
  await connection();
  try {
    const slugs = await legacySlugs(await sharedDatabase());
    return Response.json(slugs, {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch {
    return new Response(null, { status: 500 });
  }
}
