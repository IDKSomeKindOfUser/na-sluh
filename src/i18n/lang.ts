export type Lang = "ru" | "en";

/** Prepends the English prefix to a Russian address, keeping the query and hash. */
export function localPath(lang: Lang, path: string): string {
  if (lang === "ru") return path;
  if (path === "/") return "/en";
  if (path.startsWith("/?") || path.startsWith("/#")) return `/en${path.slice(1)}`;
  if (path.startsWith("/")) return `/en${path}`;
  return `/en/${path}`;
}

/** Splits an address into its language and the Russian-path equivalent. */
export function stripLang(pathname: string): { lang: Lang; path: string } {
  if (pathname === "/en") return { lang: "en", path: "/" };
  if (pathname.startsWith("/en?") || pathname.startsWith("/en#")) {
    return { lang: "en", path: `/${pathname.slice(3)}` };
  }
  if (pathname.startsWith("/en/")) {
    const rest = pathname.slice(3);
    return { lang: "en", path: rest };
  }
  return { lang: "ru", path: pathname };
}
