import type { Metadata } from "next";
import { type CSSProperties, cache } from "react";
import { isFilteredCatalog } from "@/catalog/canonical";
import { type CatalogFilters, catalogHref, parseFilters } from "@/catalog/filters";
import {
  type CatalogPage as CatalogResult,
  catalogTopics,
  searchCatalog,
  type TopicOption,
} from "@/catalog/queries";
import { CatalogControls } from "@/components/catalog-filters";
import { CatalogPendingProvider } from "@/components/catalog-pending";
import { CatalogResults } from "@/components/catalog-results";
import { ArrowIcon, BackIcon } from "@/components/icons";
import { MovingPatch } from "@/components/moving-patch";
import { PageColor } from "@/components/page-color";
import { PageTransition } from "@/components/page-transition";
import { PendingLink } from "@/components/pending-link";
import { SiteHeader } from "@/components/site-header";
import { Tangle } from "@/components/tangle";
import { sharedDatabase } from "@/db/client";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import type { Kind, Sitting } from "@/home/types";
import { type Lang, localPath } from "@/i18n/lang";
import { DEFAULT_OG_IMAGE, SITE_NAME } from "@/site";

const CATALOG_TITLE = `Каталог — ${SITE_NAME}`;
const CATALOG_DESCRIPTION =
  "Каталог аудиокниг, подкастов и YouTube-каналов: выберите, что послушать, пока заняты руки.";

interface CatalogData {
  topics: TopicOption[];
  filters: CatalogFilters;
  result: CatalogResult;
}

const loadCatalogCached = cache(
  async (
    query: string,
    topic: string | null,
    kind: Kind | null,
    sitting: Sitting | null,
    page: number,
  ): Promise<CatalogData> => {
    const requested: CatalogFilters = { query, topic, kind, sitting, page };
    const db = await sharedDatabase();
    const [topics, initial] = await Promise.all([
      catalogTopics(db, topic),
      searchCatalog(db, requested),
    ]);
    // A topic that does not exist is ignored, so the list never disagrees with the dropdown.
    const known = topic === null || topics.some((item) => item.id === topic);
    if (known) return { topics, filters: requested, result: initial };
    const filters = { ...requested, topic: null };
    const result = await searchCatalog(db, filters);
    return { topics, filters, result };
  },
);

function loadCatalog(filters: CatalogFilters): Promise<CatalogData> {
  return loadCatalogCached(
    filters.query,
    filters.topic,
    filters.kind,
    filters.sitting,
    filters.page,
  );
}

export async function catalogMetadata(
  lang: Lang,
  searchParams: Record<string, string | string[] | undefined>,
): Promise<Metadata> {
  const requested = parseFilters(searchParams);
  const filtered = isFilteredCatalog(requested);
  // A number past the end shows the last page, so the canonical address names what is shown.
  const page = !filtered && requested.page > 1 ? (await loadCatalog(requested)).result.page : 1;
  const canonical = localPath(lang, page > 1 ? `/catalog?page=${page}` : "/catalog");

  return {
    title: CATALOG_TITLE,
    description: CATALOG_DESCRIPTION,
    alternates: { canonical },
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      type: "website",
      locale: "ru_RU",
      siteName: SITE_NAME,
      title: CATALOG_TITLE,
      description: CATALOG_DESCRIPTION,
      url: canonical,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: CATALOG_TITLE,
      description: CATALOG_DESCRIPTION,
      images: [DEFAULT_OG_IMAGE],
    },
  };
}

export async function CatalogPageView({
  lang,
  searchParams,
}: {
  lang: Lang;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  // Rendered on the server for every address: the client router assumes that one path always
  // leads to one route, so a static copy for the bare address would also answer for the filters.
  const requested = parseFilters(searchParams);
  const { topics, filters, result } = await loadCatalog(requested);

  const bg = DEFAULT_COLOR;
  const ink = inkFor(bg);
  const previous =
    result.page > 1 ? catalogHref({ ...filters, page: result.page - 1 }, lang) : null;
  const next =
    result.page < result.pages ? catalogHref({ ...filters, page: result.page + 1 }, lang) : null;

  return (
    <PageTransition>
      <div
        className="page"
        style={{ "--bg": bg, "--ink": ink, backgroundColor: bg } as CSSProperties}
      >
        <PageColor color={bg} />
        <SiteHeader lang={lang} current="catalog" />
        <main id="main" tabIndex={-1} className="browse">
          <CatalogPendingProvider>
            <div className="wrap">
              <h1>Каталог</h1>
              <CatalogControls filters={filters} topics={topics} total={result.total} />
            </div>
            <CatalogResults>
              <h2 className="sr">Результаты</h2>
              <MovingPatch entries={result.entries} seen={3} />
              {result.entries.length === 0 ? (
                <div className="empty wrap">
                  <h2>Ничего не найдено</h2>
                  <p>Измените запрос или сбросьте фильтры.</p>
                  <Tangle />
                </div>
              ) : null}
              {result.pages > 1 ? (
                <nav className="pagination wrap" aria-label="Страницы">
                  {previous !== null ? (
                    <PendingLink className="link" href={previous}>
                      <BackIcon />
                      Назад
                    </PendingLink>
                  ) : null}
                  <span>
                    Страница {result.page} из {result.pages}
                  </span>
                  {next !== null ? (
                    <PendingLink className="link" href={next} prefetch>
                      Дальше
                      <ArrowIcon />
                    </PendingLink>
                  ) : null}
                </nav>
              ) : null}
            </CatalogResults>
          </CatalogPendingProvider>
        </main>
      </div>
    </PageTransition>
  );
}
