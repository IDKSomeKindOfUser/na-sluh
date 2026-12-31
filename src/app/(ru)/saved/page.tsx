import type { Metadata } from "next";
import { SavedPageView, savedMetadata } from "@/views/saved";

export const revalidate = 3600;
export const metadata: Metadata = savedMetadata("ru");

export default function SavedPage() {
  return <SavedPageView lang="ru" />;
}
