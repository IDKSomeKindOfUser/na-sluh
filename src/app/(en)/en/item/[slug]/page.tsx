import type { Metadata } from "next";
import { sitemapEntries } from "@/catalog/queries";
import { sharedDatabase } from "@/db/client";
import { ItemPageView, itemMetadata } from "@/views/item";

export const revalidate = 3600;

export async function generateStaticParams() {
  const slugs = await sitemapEntries(await sharedDatabase());
  return slugs.slice(0, 30).map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/en/item/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return itemMetadata("en", slug);
}

export default async function ItemPage({ params }: PageProps<"/en/item/[slug]">) {
  const { slug } = await params;
  return <ItemPageView lang="en" slug={slug} />;
}
