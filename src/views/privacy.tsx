import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { PageColor } from "@/components/page-color";
import { PageTransition } from "@/components/page-transition";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import { type Lang, localPath } from "@/i18n/lang";
import { privacyTexts } from "@/i18n/privacy";
import { texts } from "@/i18n/texts";
import { languageAlternates, ogImage, ogLocale } from "@/site";

export function privacyMetadata(lang: Lang): Metadata {
  const p = privacyTexts(lang);
  const title = p.title;
  const description = p.description;
  const url = localPath(lang, "/privacy");
  const image = ogImage(lang);
  return {
    title,
    description,
    alternates: languageAlternates(lang, "/privacy"),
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

export function PrivacyPageView({ lang }: { lang: Lang }) {
  const p = privacyTexts(lang);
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
        <SiteHeader lang={lang} path="/privacy" />
        <main id="main" tabIndex={-1} className="browse privacy">
          <div className="wrap">
            <h1>{t.nav.privacy}</h1>
            <div className="privacy-text">
              <p>{p.noAccounts}</p>
              <p>{p.localStore}</p>
              <p>{p.languageCookie}</p>
              <p>{p.serviceWorker}</p>
              <p>{p.vercel}</p>
              <p>
                {p.youtubeApi.before}
                <a
                  href="https://policies.google.com/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {p.googlePolicy}
                </a>
                {p.youtubeApi.between}
                <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">
                  {p.youtubeTerms}
                </a>
                {p.youtubeApi.after}
              </p>
              <p>{p.youtubeLinks}</p>
              <p>{p.librivox}</p>
              <p>
                {p.contact.before}
                <a
                  href="https://github.com/IDKSomeKindOfUser/na-sluh/issues"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {p.issuesLink}
                </a>
                {p.contact.after}
              </p>
            </div>
          </div>
        </main>
      </div>
    </PageTransition>
  );
}
