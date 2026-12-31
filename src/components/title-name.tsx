import type { Lang } from "@/i18n/lang";

const CYRILLIC = /[а-яё]/i;

export function hasCyrillic(value: string): boolean {
  return CYRILLIC.test(value);
}

/** Splits a phrase around a record title: the text before it, the title and the text after. */
export function splitTitle(
  text: string,
  title: string,
  occurrence: "first" | "last" = "first",
): [string, string, string] {
  if (title === "") return [text, "", ""];
  const at = occurrence === "last" ? text.lastIndexOf(title) : text.indexOf(title);
  if (at < 0) return [text, "", ""];
  return [text.slice(0, at), title, text.slice(at + title.length)];
}

/**
 * A phrase with a catalogue or shelf title inside. On English pages the Russian title sits in
 * its own lang="ru" element, while the English words around it keep the language of the page.
 */
export function TitleName({
  text,
  title,
  lang,
  occurrence = "first",
}: {
  text: string;
  title: string;
  lang: Lang;
  occurrence?: "first" | "last";
}) {
  const [before, middle, after] = splitTitle(text, title, occurrence);
  return (
    <>
      {before}
      <span lang={lang === "en" && hasCyrillic(middle) ? "ru" : undefined}>{middle}</span>
      {after}
    </>
  );
}
