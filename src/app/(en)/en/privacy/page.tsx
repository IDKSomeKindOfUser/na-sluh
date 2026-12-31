import type { Metadata } from "next";
import { PrivacyPageView, privacyMetadata } from "@/views/privacy";

export const metadata: Metadata = privacyMetadata("en");

export default function PrivacyPage() {
  return <PrivacyPageView lang="en" />;
}
