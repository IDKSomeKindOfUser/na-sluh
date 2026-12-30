import type { Metadata } from "next";
import { connection } from "next/server";
import { homeEntries } from "@/catalog/home-entries";
import { HomePicker } from "@/components/home-picker";
import { SiteHeader } from "@/components/site-header";
import { sharedDatabase } from "@/db/client";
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

export default async function Home() {
  // The list is read on every request, never at build time.
  await connection();
  const entries = await homeEntries(await sharedDatabase());
  return (
    <HomePicker entries={entries}>
      <SiteHeader />
    </HomePicker>
  );
}
