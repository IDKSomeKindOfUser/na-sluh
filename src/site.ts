import { type Lang, localPath } from "@/i18n/lang";

export const SITE_NAME = "На слух";

const DEFAULT_SITE_URL = "https://na-sluh.vercel.app";

export const SITE_DESCRIPTION =
  "Что включить послушать, пока заняты руки: аудиокниги, подкасты и YouTube-каналы.";

/** Public base address without a trailing slash. */
export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.SITE_URL?.trim();
  const base = raw ? raw.replace(/\/+$/, "") : "";
  return base === "" ? DEFAULT_SITE_URL : base;
}

export function absoluteUrl(path = "/"): string {
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${siteUrl()}${suffix}`;
}

export const DEFAULT_OG_IMAGE = {
  url: absoluteUrl("/og.png"),
  width: 1200,
  height: 630,
  alt: SITE_NAME,
};

export const DEFAULT_OG_IMAGE_EN = {
  url: absoluteUrl("/og-en.png"),
  width: 1200,
  height: 630,
  alt: "Na Sluh",
};

export function ogImage(lang: Lang) {
  return lang === "en" ? DEFAULT_OG_IMAGE_EN : DEFAULT_OG_IMAGE;
}

export function ogLocale(lang: Lang): "ru_RU" | "en_GB" {
  return lang === "en" ? "en_GB" : "ru_RU";
}

/** Canonical address of the page and its versions in both languages. */
export function languageAlternates(lang: Lang, russianPath: string) {
  const russian = absoluteUrl(russianPath);
  const english = absoluteUrl(localPath("en", russianPath));
  return {
    canonical: lang === "en" ? english : russian,
    languages: {
      ru: russian,
      en: english,
      "x-default": russian,
    },
  };
}
