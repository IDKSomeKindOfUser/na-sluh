import type { Metadata } from "next";
import { HomeQueryView, homeMetadata } from "@/views/home";

export const metadata: Metadata = homeMetadata("en");

export default async function HomeWithQuery({ searchParams }: PageProps<"/en/with-query/home">) {
  const params = await searchParams;
  return <HomeQueryView lang="en" searchParams={params} />;
}
