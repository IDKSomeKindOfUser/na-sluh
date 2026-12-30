import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { sitemapEntries } from "@/catalog/queries";
import { sharedDatabase } from "@/db/client";
import { siteUrl } from "@/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // The list is read on every request, never at build time.
  await connection();
  const slugs = await sitemapEntries(await sharedDatabase());
  const base = siteUrl();
  return [
    { url: `${base}/` },
    { url: `${base}/catalog` },
    ...slugs.map((slug) => ({ url: `${base}/item/${slug}` })),
  ];
}
