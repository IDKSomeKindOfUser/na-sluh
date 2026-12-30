import { connection } from "next/server";
import { homeEntries } from "@/catalog/home-entries";
import { HomePicker } from "@/components/home-picker";
import { SiteHeader } from "@/components/site-header";
import { sharedDatabase } from "@/db/client";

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
