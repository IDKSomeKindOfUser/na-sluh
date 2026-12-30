import type { Metadata } from "next";
import { HomeView, homeMetadata } from "@/components/home-view";
import { parseState } from "@/home/state";

export const revalidate = 3600;
export const metadata: Metadata = homeMetadata;

export default async function Home() {
  return <HomeView initialState={parseState({})} />;
}
