import type { Metadata } from "next";
import { Onest } from "next/font/google";
import type { ComponentType, ReactNode } from "react";
import { AknigaWindow } from "@/components/akniga-window";
import { DeckGate } from "@/components/deck-gate";
import { FocusMain } from "@/components/focus-main";
import { Motion } from "@/components/motion";
import { OfflineWorker } from "@/components/offline-worker";
import { PageFade } from "@/components/page-fade";
import { TransitionOrigin } from "@/components/transition-origin";
import { type Lang, localPath } from "@/i18n/lang";
import { texts } from "@/i18n/texts";
import { ogImage, ogLocale, siteUrl } from "@/site";
import "../app/globals.css";
import "../app/transitions.css";
import "../app/motion.css";
import "../app/logo.css";
import "../app/keys.css";
import "../app/cards.css";
import "../app/marks.css";
import "../app/controls.css";
import "../app/deck.css";
import "../app/video-deck.css";
import "../app/fresh.css";
import "../app/toys.css";
import "../app/shuffle.css";

const onest = Onest({
  subsets: ["latin", "cyrillic"],
  weight: "variable",
  variable: "--font-onest",
  display: "swap",
});

export function rootMetadata(lang: Lang): Metadata {
  const { name, description } = texts(lang).site;
  const url = localPath(lang, "/");
  const image = ogImage(lang);
  return {
    metadataBase: new URL(siteUrl()),
    title: name,
    description,
    manifest: lang === "en" ? "/en-manifest.webmanifest" : "/manifest.webmanifest",
    openGraph: {
      type: "website",
      locale: ogLocale(lang),
      siteName: name,
      title: name,
      description,
      url,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: name,
      description,
      images: [image],
    },
    icons: {
      icon: [
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
    },
  };
}

interface RootShellProps {
  lang: Lang;
  Provider: ComponentType<{ children: ReactNode }>;
  children: ReactNode;
}

export function RootShell({ lang, Provider, children }: RootShellProps) {
  return (
    <html lang={lang} className={onest.variable}>
      <body>
        <Provider>
          <a className="skip" href="#main">
            {texts(lang).skip.toContent}
          </a>
          <FocusMain />
          <OfflineWorker />
          <TransitionOrigin />
          <PageFade />
          <Motion />
          <AknigaWindow />
          {children}
          <DeckGate />
        </Provider>
      </body>
    </html>
  );
}
