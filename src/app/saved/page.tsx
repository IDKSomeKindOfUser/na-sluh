import type { Metadata } from "next";
import { connection } from "next/server";
import type { CSSProperties } from "react";
import { publishedEntries } from "@/catalog/home-entries";
import { PageColor } from "@/components/page-color";
import { SavedView } from "@/components/saved-view";
import { SiteHeader } from "@/components/site-header";
import { sharedDatabase } from "@/db/client";
import { DEFAULT_COLOR, inkFor } from "@/home/format";

export const metadata: Metadata = {
  title: "Отложенное — На слух",
  robots: { index: false, follow: false },
};

export default async function SavedPage() {
  await connection();
  const entries = await publishedEntries(await sharedDatabase());
  const bg = DEFAULT_COLOR;
  const ink = inkFor(bg);

  return (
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
        <SavedView entries={entries} />
      </main>
    </div>
  );
}
