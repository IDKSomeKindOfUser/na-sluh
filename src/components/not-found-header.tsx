"use client";

import { usePathname } from "next/navigation";
import { type Lang, stripLang } from "@/i18n/lang";
import { SiteHeader } from "./site-header";

/** Header of a 404 page: the language switch keeps the address that was not found. */
export function NotFoundHeader({ lang }: { lang: Lang }) {
  const { path } = stripLang(usePathname());
  return <SiteHeader lang={lang} path={path} />;
}
