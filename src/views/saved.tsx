import type { Metadata } from "next";
import { type CSSProperties, Suspense } from "react";
import { PageColor } from "@/components/page-color";
import { PageTransition } from "@/components/page-transition";
import { SavedView } from "@/components/saved-view";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import { type Lang, localPath } from "@/i18n/lang";
import { texts } from "@/i18n/texts";
import { languageAlternates, ogImage, ogLocale } from "@/site";

export function savedMetadata(lang: Lang): Metadata {
  const title = texts(lang).saved.title;
  const description = texts(lang).saved.description;
  const url = localPath(lang, "/saved");
  const image = ogImage(lang);
  return {
    title,
    description,
    alternates: languageAlternates(lang, "/saved"),
    robots: { index: false, follow: false },
    openGraph: {
      type: "website",
      locale: ogLocale(lang),
      siteName: texts(lang).site.name,
      title,
      description,
      url,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

export function SavedPageView({ lang }: { lang: Lang }) {
  const t = texts(lang);
  const bg = DEFAULT_COLOR;
  const ink = inkFor(bg);

  return (
    <PageTransition>
      <div
        className="page"
        style={{ "--bg": bg, "--ink": ink, backgroundColor: bg } as CSSProperties}
      >
        <PageColor color={bg} />
        <SiteHeader lang={lang} current="saved" path="/saved" />
        <main id="main" tabIndex={-1} className="browse">
          <div className="wrap">
            <h1>{t.nav.saved}</h1>
          </div>
          <noscript>
            <div className="empty wrap">
              <p>{t.saved.noscript}</p>
            </div>
          </noscript>
          <Suspense fallback={null}>
            <SavedView />
          </Suspense>
        </main>
      </div>
    </PageTransition>
  );
}
