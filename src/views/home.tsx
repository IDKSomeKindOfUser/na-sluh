import type { Metadata } from "next";
import { homeEntries } from "@/catalog/home-entries";
import { HomePicker } from "@/components/home-picker";
import { SiteHeader } from "@/components/site-header";
import { sharedDatabase } from "@/db/client";
import { entryColor } from "@/home/drawn";
import { DEFAULT_COLOR } from "@/home/format";
import { currentPick, poolFor } from "@/home/recommend";
import { parseState } from "@/home/state";
import type { HomeState } from "@/home/types";
import { type Lang, localPath } from "@/i18n/lang";
import { DEFAULT_OG_IMAGE, SITE_DESCRIPTION, SITE_NAME } from "@/site";

export function homeMetadata(lang: Lang): Metadata {
  const url = localPath(lang, "/");
  return {
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      locale: "ru_RU",
      siteName: SITE_NAME,
      title: SITE_NAME,
      description: SITE_DESCRIPTION,
      url,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: SITE_NAME,
      description: SITE_DESCRIPTION,
      images: [DEFAULT_OG_IMAGE],
    },
  };
}

export async function HomeView({ lang, initialState }: { lang: Lang; initialState: HomeState }) {
  const entries = await homeEntries(await sharedDatabase());
  const pool = poolFor(entries, initialState.activity, initialState.time, initialState.pieces);
  const pick = currentPick(pool.entries, initialState.slug);
  const bg = pick === null ? DEFAULT_COLOR : entryColor(pick);

  return (
    <>
      {/* The first frame paints the record colour before hydration; the wash stays layered above it. */}
      <style>{`:root{background-color:${bg}}`}</style>
      <HomePicker entries={entries} initialState={initialState}>
        <SiteHeader lang={lang} />
      </HomePicker>
    </>
  );
}

export async function HomeQueryView({
  lang,
  searchParams,
}: {
  lang: Lang;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  return <HomeView lang={lang} initialState={parseState(searchParams)} />;
}
