import { en } from "./en";
import type { Lang } from "./lang";
import { ru, type Texts } from "./ru";

export function texts(lang: Lang): Texts {
  return lang === "en" ? en : ru;
}
