import type { Metadata } from "next";
import { connection } from "next/server";
import { homeEntries } from "@/catalog/home-entries";
import { HomePicker } from "@/components/home-picker";
import { SiteHeader } from "@/components/site-header";
import { sharedDatabase } from "@/db/client";
import { DEFAULT_COLOR } from "@/home/format";
import { currentPick, poolFor } from "@/home/recommend";
import { parseState } from "@/home/state";
import { DEFAULT_OG_IMAGE, SITE_DESCRIPTION, SITE_NAME } from "@/site";

export const metadata: Metadata = {
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "ru_RU",
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: "/",
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
};

export default async function Home({ searchParams }: PageProps<"/">) {
  // The list is read on every request, never at build time.
  await connection();
  const params = await searchParams;
  const entries = await homeEntries(await sharedDatabase());
  const initialState = parseState(params);
  const pool = poolFor(entries, initialState.activity, initialState.time, initialState.pieces);
  const pick = currentPick(pool.entries, initialState.slug);
  const bg = pick?.color ?? DEFAULT_COLOR;
  return (
    <>
      {/* The first frame paints the record colour before hydration; the wash stays layered above it. */}
      <style>{`:root{background-color:${bg}}`}</style>
      <HomePicker entries={entries} initialState={initialState}>
        <SiteHeader />
      </HomePicker>
    </>
  );
}
