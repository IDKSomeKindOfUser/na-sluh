"use client";

import type { ReactNode } from "react";
import { TextsProvider } from "./client";
import { ru } from "./ru";

export function RuTexts({ children }: { children: ReactNode }) {
  return (
    <TextsProvider lang="ru" texts={ru}>
      {children}
    </TextsProvider>
  );
}
