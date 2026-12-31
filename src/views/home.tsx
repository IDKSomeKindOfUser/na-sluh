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
import { type Lang, localPath, queryString } from "@/i18n/lang";
import { texts } from "@/i18n/texts";
import { languageAlternates, ogImage, ogLocale } from "@/site";

export function homeMetadata(lang: Lang): Metadata {
  const t = texts(lang);
  const url = localPath(lang, "/");
  const image = ogImage(lang);
  return {
    title: t.site.name,
    description: t.site.description,
    alternates: languageAlternates(lang, "/"),
    openGraph: {
      type: "website",
      locale: ogLocale(lang),
      siteName: t.site.name,
      title: t.site.name,
      description: t.site.description,
      url,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: t.site.name,
      description: t.site.description,
      images: [image],
    },
  };
}

export async function HomeView({
  lang,
  initialState,
  query,
}: {
  lang: Lang;
  initialState: HomeState;
  query?: string;
}) {
  const entries = await homeEntries(await sharedDatabase());
  const pool = poolFor(entries, initialState.activity, initialState.time, initialState.pieces);
  const pick = currentPick(pool.entries, initialState.slug);
  const bg = pick === null ? DEFAULT_COLOR : entryColor(pick);

  return (
    <>
      {/* The first frame paints the record colour before hydration; the wash stays layered above it. */}
      <style>{`:root{background-color:${bg}}`}</style>
      <HomePicker entries={entries} initialState={initialState}>
        <SiteHeader lang={lang} path="/" query={query} />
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
  const initialState = parseState(searchParams);
  return <HomeView lang={lang} initialState={initialState} query={queryString(searchParams)} />;
}
