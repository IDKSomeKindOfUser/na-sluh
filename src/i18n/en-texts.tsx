"use client";

import type { ReactNode } from "react";
import { TextsProvider } from "./client";
import { en } from "./en";

export function EnTexts({ children }: { children: ReactNode }) {
  return (
    <TextsProvider lang="en" texts={en}>
      {children}
    </TextsProvider>
  );
}
