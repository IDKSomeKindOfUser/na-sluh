import type { CSSProperties } from "react";
import { ArrowIcon } from "@/components/icons";
import { PageColor } from "@/components/page-color";
import { PageTransition } from "@/components/page-transition";
import { PendingLink } from "@/components/pending-link";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import { type Lang, localPath } from "@/i18n/lang";

export function NotFoundView({ lang }: { lang: Lang }) {
  const bg = DEFAULT_COLOR;
  const ink = inkFor(bg);
  return (
    <PageTransition>
      <div
        className="page"
        style={{ "--bg": bg, "--ink": ink, backgroundColor: bg } as CSSProperties}
      >
        <PageColor color={bg} />
        <SiteHeader lang={lang} />
        <main id="main" tabIndex={-1} className="wrap error">
          <h1>Такой записи нет</h1>
          <PendingLink className="link" href={localPath(lang, "/catalog")}>
            В каталог
            <ArrowIcon />
          </PendingLink>
        </main>
      </div>
    </PageTransition>
  );
}
