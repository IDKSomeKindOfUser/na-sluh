import type { Metadata } from "next";
import { parseState } from "@/home/state";
import { HomeView, homeMetadata } from "@/views/home";

export const revalidate = 3600;
export const metadata: Metadata = homeMetadata("ru");

export default async function Home() {
  return <HomeView lang="ru" initialState={parseState({})} />;
}
