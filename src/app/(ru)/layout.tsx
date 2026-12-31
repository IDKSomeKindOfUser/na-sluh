import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { RootShell, rootMetadata } from "@/components/root-shell";
import { RuTexts } from "@/i18n/ru-texts";

export const metadata: Metadata = rootMetadata("ru");
export const viewport: Viewport = { themeColor: "#086775" };

export default function RuLayout({ children }: { children: ReactNode }) {
  return (
    <RootShell lang="ru" Provider={RuTexts}>
      {children}
    </RootShell>
  );
}
