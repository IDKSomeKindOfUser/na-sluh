"use client";

import { createContext, type ReactNode, useContext } from "react";
import type { Lang } from "./lang";
import type { Texts } from "./ru";

interface TextsValue {
  lang: Lang;
  texts: Texts;
}

const TextsContext = createContext<TextsValue | null>(null);

export function TextsProvider({
  lang,
  texts,
  children,
}: {
  lang: Lang;
  texts: Texts;
  children: ReactNode;
}) {
  return <TextsContext.Provider value={{ lang, texts }}>{children}</TextsContext.Provider>;
}

export function useTexts(): Texts {
  const value = useContext(TextsContext);
  if (value === null) throw new Error("useTexts must be used inside TextsProvider");
  return value.texts;
}

export function useLang(): Lang {
  const value = useContext(TextsContext);
  if (value === null) throw new Error("useLang must be used inside TextsProvider");
  return value.lang;
}
