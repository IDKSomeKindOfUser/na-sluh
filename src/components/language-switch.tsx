"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type Lang, localPath } from "@/i18n/lang";

const YEAR_SECONDS = 31536000;

function otherLang(lang: Lang): Lang {
  return lang === "ru" ? "en" : "ru";
}

function hasLangCookie(): boolean {
  return document.cookie.split(";").some((part) => part.trim().startsWith("lang="));
}

function isRussian(tag: string): boolean {
  const lower = tag.toLowerCase();
  return lower === "ru" || lower.startsWith("ru-") || lower.startsWith("ru_");
}

function rememberLang(lang: Lang): void {
  // biome-ignore lint/suspicious/noDocumentCookie: older browsers have no Cookie Store API.
  document.cookie = `lang=${lang}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
}

interface LanguageSwitchProps {
  lang: Lang;
  /** The Russian address of the screen, without the language prefix and the query. */
  path: string;
  /** The query known on the server, so the link keeps it without JavaScript. */
  query?: string;
}

export function LanguageSwitch({ lang, path, query = "" }: LanguageSwitchProps) {
  const target = otherLang(lang);
  const [search, setSearch] = useState(query);
  const anchor = useRef<HTMLAnchorElement>(null);
  const href = localPath(target, `${path}${search}`);

  const readAddress = useCallback(() => {
    const current = window.location.search;
    anchor.current?.setAttribute("href", localPath(target, `${path}${current}`));
    setSearch((previous) => (previous === current ? previous : current));
  }, [path, target]);

  useEffect(() => {
    readAddress();
    if (lang !== "en") return;
    if (hasLangCookie()) return;
    if ((navigator.languages ?? []).some(isRussian)) return;
    rememberLang("en");
  }, [lang, readAddress]);

  const rememberChoice = () => {
    rememberLang(target);
  };

  return (
    <a
      ref={anchor}
      className="lang-switch"
      href={href}
      hrefLang={target}
      lang={target}
      aria-label={target === "en" ? "EN, English version" : "RU, русская версия"}
      draggable={false}
      onPointerDown={readAddress}
      onFocus={readAddress}
      onClick={() => {
        readAddress();
        rememberChoice();
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        readAddress();
        rememberChoice();
      }}
    >
      {target === "en" ? "EN" : "RU"}
    </a>
  );
}
