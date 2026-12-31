import type { Metadata } from "next";
import { CatalogPageView, catalogMetadata } from "@/views/catalog";

export async function generateMetadata({ searchParams }: PageProps<"/catalog">): Promise<Metadata> {
  return catalogMetadata("ru", await searchParams);
}

export default async function CatalogPage({ searchParams }: PageProps<"/catalog">) {
  return <CatalogPageView lang="ru" searchParams={await searchParams} />;
}
