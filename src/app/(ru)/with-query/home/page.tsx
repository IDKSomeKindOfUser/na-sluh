import type { Metadata } from "next";
import { HomeQueryView, homeMetadata } from "@/views/home";

export const metadata: Metadata = homeMetadata("ru");

export default async function HomeWithQuery({ searchParams }: PageProps<"/with-query/home">) {
  const params = await searchParams;
  return <HomeQueryView lang="ru" searchParams={params} />;
}
