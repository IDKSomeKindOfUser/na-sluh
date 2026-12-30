export const SITE_NAME = "На слух";

export const DEFAULT_SITE_URL = "https://na-sluh.vercel.app";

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
