import type { Metadata } from "next";
import { type CSSProperties, Suspense } from "react";
import { publishedEntries } from "@/catalog/home-entries";
import { PageColor } from "@/components/page-color";
import { PageTransition } from "@/components/page-transition";
import { SavedView } from "@/components/saved-view";
import { SiteHeader } from "@/components/site-header";
import { sharedDatabase } from "@/db/client";
import { DEFAULT_COLOR, inkFor } from "@/home/format";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Отложенное — На слух",
  robots: { index: false, follow: false },
};

export default async function SavedPage() {
  const entries = await publishedEntries(await sharedDatabase());
  const bg = DEFAULT_COLOR;
  const ink = inkFor(bg);

  return (
    <PageTransition>
      <div
        className="page"
        style={{ "--bg": bg, "--ink": ink, backgroundColor: bg } as CSSProperties}
      >
        <PageColor color={bg} />
        <SiteHeader current="saved" />
        <main id="main" tabIndex={-1} className="browse">
          <div className="wrap">
            <h1>Отложенное</h1>
          </div>
          <noscript>
            <div className="empty wrap">
              <p>Отметки хранятся в браузере. Чтобы увидеть их, включите JavaScript.</p>
            </div>
          </noscript>
          <Suspense fallback={null}>
            <SavedView entries={entries} />
          </Suspense>
        </main>
      </div>
    </PageTransition>
  );
}
