import type { Metadata } from "next";
import { PrivacyPageView, privacyMetadata } from "@/views/privacy";

export const metadata: Metadata = privacyMetadata("ru");

export default function PrivacyPage() {
  return <PrivacyPageView lang="ru" />;
}
