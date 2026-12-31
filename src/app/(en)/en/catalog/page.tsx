import type { Metadata } from "next";
import { CatalogPageView, catalogMetadata } from "@/views/catalog";

export async function generateMetadata({
  searchParams,
}: PageProps<"/en/catalog">): Promise<Metadata> {
  return catalogMetadata("en", await searchParams);
}

export default async function CatalogPage({ searchParams }: PageProps<"/en/catalog">) {
  return <CatalogPageView lang="en" searchParams={await searchParams} />;
}
