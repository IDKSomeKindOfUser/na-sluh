import type { Metadata } from "next";
import { homeEntries } from "@/catalog/home-entries";
import { HomePicker } from "@/components/home-picker";
import { SiteHeader } from "@/components/site-header";
import { sharedDatabase } from "@/db/client";
import { entryColor } from "@/home/drawn";
import { DEFAULT_COLOR } from "@/home/format";
import { currentPick, poolFor } from "@/home/recommend";
import type { HomeState } from "@/home/types";
import { DEFAULT_OG_IMAGE, SITE_DESCRIPTION, SITE_NAME } from "@/site";

export const homeMetadata: Metadata = {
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

export async function HomeView({ initialState }: { initialState: HomeState }) {
  const entries = await homeEntries(await sharedDatabase());
  const pool = poolFor(entries, initialState.activity, initialState.time, initialState.pieces);
  const pick = currentPick(pool.entries, initialState.slug);
  const bg = pick === null ? DEFAULT_COLOR : entryColor(pick);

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
