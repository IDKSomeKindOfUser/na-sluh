import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { PageColor } from "@/components/page-color";
import { PageTransition } from "@/components/page-transition";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import { type Lang, localPath } from "@/i18n/lang";

export function privacyMetadata(lang: Lang): Metadata {
  return {
    title: "Конфиденциальность — На слух",
    description: "Что сайт «На слух» хранит в браузере и какие запросы уходят на другие сайты.",
    alternates: { canonical: localPath(lang, "/privacy") },
  };
}

export function PrivacyPageView({ lang }: { lang: Lang }) {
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
        <main id="main" tabIndex={-1} className="browse privacy">
          <div className="wrap">
            <h1>Конфиденциальность</h1>
            <div className="privacy-text">
              <p>У сайта нет учётных записей, аналитики и рекламы.</p>
              <p>
                Отметки записей, своя полка, скорость плеера и места прослушивания хранятся только в
                браузере, в localStorage. На сервере их нет.
              </p>
              <p>
                Service worker хранит только страницу «Нет сети», чтобы показать её без интернета.
                Страницы сайта, звук и видео он не кеширует.
              </p>
              <p>Сайт размещён на Vercel. Vercel ведёт технические журналы запросов.</p>
              <p>
                Списки свежих видео на страницах каналов приходят из YouTube API Services. К ним
                применяются{" "}
                <a
                  href="https://policies.google.com/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Политика конфиденциальности Google
                </a>{" "}
                и{" "}
                <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">
                  Условия использования YouTube
                </a>
                .
              </p>
              <p>
                Когда вы включаете книгу с YouTube, страница загружает скрипт с youtube.com и плеер
                с youtube-nocookie.com. Google получает запрос посетителя и может хранить данные в
                браузере.
              </p>
              <p>
                Звук книг LibriVox загружается с archive.org, а выпусков подкастов — с серверов их
                площадок. Эти сайты видят запрос посетителя. Ссылки на akniga открывают akniga.org,
                и этот сайт тоже видит запрос.
              </p>
              <p>
                Вопросы и жалобы можно оставить в{" "}
                <a
                  href="https://github.com/IDKSomeKindOfUser/na-sluh/issues"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  issues на GitHub
                </a>
                .
              </p>
            </div>
          </div>
        </main>
      </div>
    </PageTransition>
  );
}
