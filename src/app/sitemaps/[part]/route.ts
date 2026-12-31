import { connection } from "next/server";
import { sitemapCount, sitemapEntries } from "@/catalog/queries";
import {
  parseSitemapPart,
  SITEMAP_PART_SIZE,
  sitemapPartCount,
  sitemapPartRange,
  sitemapUrlSetXml,
} from "@/catalog/sitemap";
import { sharedDatabase } from "@/db/client";
import { siteUrl } from "@/site";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ part: string }> },
): Promise<Response> {
  // The list is read on every request, never at build time.
  await connection();
  const { part: segment } = await params;
  const part = parseSitemapPart(segment);
  if (part === null) return new Response(null, { status: 404 });

  try {
    const db = await sharedDatabase();
    const parts = sitemapPartCount(await sitemapCount(db), SITEMAP_PART_SIZE);
    if (part > parts) return new Response(null, { status: 404 });
    const slugs = await sitemapEntries(db, sitemapPartRange(part, SITEMAP_PART_SIZE));
    return new Response(sitemapUrlSetXml(siteUrl(), part, slugs), {
      headers: { "Content-Type": "application/xml" },
    });
  } catch {
    return new Response("Не получилось собрать карту сайта", { status: 500 });
  }
}
