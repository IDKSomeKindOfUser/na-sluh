import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { RootShell, rootMetadata } from "@/components/root-shell";
import { EnTexts } from "@/i18n/en-texts";

export const metadata: Metadata = rootMetadata("en");
export const viewport: Viewport = { themeColor: "#086775" };

export default function EnLayout({ children }: { children: ReactNode }) {
  return (
    <RootShell lang="en" Provider={EnTexts}>
      {children}
    </RootShell>
  );
}
