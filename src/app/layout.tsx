import type { Metadata, Viewport } from "next";
import { Onest } from "next/font/google";
import { AknigaWindow } from "@/components/akniga-window";
import { DeckGate } from "@/components/deck-gate";
import { FocusMain } from "@/components/focus-main";
import { Motion } from "@/components/motion";
import { OfflineWorker } from "@/components/offline-worker";
import { PageFade } from "@/components/page-fade";
import { TransitionOrigin } from "@/components/transition-origin";
import { DEFAULT_OG_IMAGE, SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/site";
import "./globals.css";
import "./transitions.css";
import "./motion.css";
import "./logo.css";
import "./keys.css";
import "./cards.css";
import "./marks.css";
import "./controls.css";
import "./deck.css";
import "./video-deck.css";
import "./fresh.css";
import "./toys.css";
import "./shuffle.css";

const onest = Onest({
  subsets: ["latin", "cyrillic"],
  weight: "variable",
  variable: "--font-onest",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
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
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#086775",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={onest.variable}>
      <body>
        <a className="skip" href="#main">
          К содержимому
        </a>
        <FocusMain />
        <OfflineWorker />
        <TransitionOrigin />
        <PageFade />
        <Motion />
        <AknigaWindow />
        {children}
        <DeckGate />
      </body>
    </html>
  );
}
