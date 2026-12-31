import type { CSSProperties } from "react";
import { ArrowIcon } from "@/components/icons";
import { NotFoundHeader } from "@/components/not-found-header";
import { PageColor } from "@/components/page-color";
import { PageTransition } from "@/components/page-transition";
import { PendingLink } from "@/components/pending-link";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import { type Lang, localPath } from "@/i18n/lang";
import { texts } from "@/i18n/texts";

export function NotFoundView({ lang }: { lang: Lang }) {
  const t = texts(lang);
  const bg = DEFAULT_COLOR;
  const ink = inkFor(bg);
  return (
    <PageTransition>
      <div
        className="page"
        style={{ "--bg": bg, "--ink": ink, backgroundColor: bg } as CSSProperties}
      >
        <PageColor color={bg} />
        <NotFoundHeader lang={lang} />
        <main id="main" tabIndex={-1} className="wrap error">
          <h1>{t.notFound.heading}</h1>
          <PendingLink className="link" href={localPath(lang, "/catalog")}>
            {t.nav.toCatalog}
            <ArrowIcon />
          </PendingLink>
        </main>
      </div>
    </PageTransition>
  );
}
