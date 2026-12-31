import { type Lang, localPath } from "@/i18n/lang";
import { texts } from "@/i18n/texts";
import { BookmarkIcon, CatalogueIcon, LogoIcon } from "./icons";
import { LanguageSwitch } from "./language-switch";
import { PendingLink } from "./pending-link";

function Reel() {
  return (
    <span className="reel">
      <svg aria-hidden="true" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="48" fill="var(--black)" />
        <circle cx="50" cy="50" r="44" stroke="var(--paper)" strokeOpacity="0.35" />
        <g fill="none" stroke="var(--paper)" strokeOpacity="0.3" strokeWidth="2">
          <circle cx="50" cy="50" r="40" />
          <circle cx="50" cy="50" r="36" />
          <circle cx="50" cy="50" r="32" />
        </g>
        <circle cx="50" cy="50" r="26" fill="var(--black)" />
        <g transform="translate(18 18)" fill="var(--accent)" stroke="var(--black)">
          <path d="M32 9 37 10 38 16 43 18 48 15 52 20 48 25 49 30 55 32 54 38 48 39 45 43 48 48 43 52 38 48 33 49 32 55 26 54 25 48 20 46 15 49 11 44 15 39 14 33 9 32 10 26 16 25 18 20 15 15 20 11 25 15 30 14Z" />
        </g>
        <circle cx="50" cy="50" r="10" fill="var(--black)" />
        <circle cx="50" cy="36" r="2.3" fill="var(--paper)" stroke="none" />
      </svg>
    </span>
  );
}

export function SiteHeader({
  lang,
  current,
  path,
  query,
}: {
  lang: Lang;
  current?: "catalog" | "saved";
  path: string;
  query?: string;
}) {
  const t = texts(lang);
  const russian = lang === "ru";
  return (
    <header className="row wrap">
      <PendingLink
        href={localPath(lang, "/")}
        className="brand"
        aria-label={t.site.name}
        draggable={false}
      >
        <LogoIcon />
        <span className="label" aria-hidden="true" lang={russian ? "ru" : undefined}>
          {[...t.site.name].map((char) => (
            <span className="letter" key={char}>
              {char}
            </span>
          ))}
        </span>
        <span className="cassette" aria-hidden="true" lang={russian ? "ru" : undefined}>
          <span className="cassette-label">
            <b>{t.site.side}</b>
            {t.site.name}
          </span>
          <span className="hubs">
            <Reel />
            <Reel />
          </span>
        </span>
      </PendingLink>
      <nav aria-label={t.nav.sections}>
        {/* The catalogue is rendered on request, so it is loaded in full ahead of the click. */}
        <PendingLink
          href={localPath(lang, "/catalog")}
          prefetch
          aria-current={current === "catalog" ? "page" : undefined}
        >
          <CatalogueIcon />
          {t.nav.catalog}
        </PendingLink>
        <PendingLink
          href={localPath(lang, "/saved")}
          aria-label={t.nav.saved}
          aria-current={current === "saved" ? "page" : undefined}
        >
          <BookmarkIcon />
          <span className="nav-label">{t.nav.saved}</span>
        </PendingLink>
        <LanguageSwitch lang={lang} path={path} query={query} />
      </nav>
    </header>
  );
}
