import type { Metadata } from "next";
import { sitemapEntries } from "@/catalog/queries";
import { sharedDatabase } from "@/db/client";
import { ItemPageView, itemMetadata } from "@/views/item";

export const revalidate = 3600;

// Links load records ahead only when the build has drawn at least one of them.
export async function generateStaticParams() {
  const slugs = await sitemapEntries(await sharedDatabase());
  return slugs.slice(0, 300).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/item/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return itemMetadata("ru", slug);
}

export default async function ItemPage({ params }: PageProps<"/item/[slug]">) {
  const { slug } = await params;
  return <ItemPageView lang="ru" slug={slug} />;
}
