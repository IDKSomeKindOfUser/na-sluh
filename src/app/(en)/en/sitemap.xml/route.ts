import { connection } from "next/server";
import { sitemapCount, sitemapEntries } from "@/catalog/queries";
import {
  SITEMAP_PART_SIZE,
  sitemapIndexXml,
  sitemapPartCount,
  sitemapPartRange,
  sitemapUrlSetXml,
} from "@/catalog/sitemap";
import { sharedDatabase } from "@/db/client";
import { siteUrl } from "@/site";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  // The list is read on every request, never at build time.
  await connection();
  try {
    const db = await sharedDatabase();
    const parts = sitemapPartCount(await sitemapCount(db), SITEMAP_PART_SIZE);
    const xml =
      parts > 1
        ? sitemapIndexXml(siteUrl(), parts, "en")
        : sitemapUrlSetXml(
            siteUrl(),
            1,
            await sitemapEntries(db, sitemapPartRange(1, SITEMAP_PART_SIZE)),
            "en",
          );
    return new Response(xml, {
      headers: { "Content-Type": "application/xml" },
    });
  } catch {
    return new Response("Could not build the sitemap", { status: 500 });
  }
}
