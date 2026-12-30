import type { Metadata } from "next";
import { HomeView, homeMetadata } from "@/components/home-view";
import { parseState } from "@/home/state";

export const metadata: Metadata = homeMetadata;

export default async function HomeWithQuery({ searchParams }: PageProps<"/with-query/home">) {
  const params = await searchParams;
  return <HomeView initialState={parseState(params)} />;
}
