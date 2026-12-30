import type { Metadata } from "next";
import { connection } from "next/server";
import type { CSSProperties } from "react";
import { isFilteredCatalog } from "@/catalog/canonical";
import { catalogHref, parseFilters } from "@/catalog/filters";
import { catalogTopics, searchCatalog } from "@/catalog/queries";
import { CatalogControls } from "@/components/catalog-filters";
import { CatalogPendingProvider } from "@/components/catalog-pending";
import { CatalogResults } from "@/components/catalog-results";
import { ArrowIcon, BackIcon } from "@/components/icons";
import { PageColor } from "@/components/page-color";
import { PendingLink } from "@/components/pending-link";
import { RecordPatch } from "@/components/record-blocks";
import { SiteHeader } from "@/components/site-header";
import { sharedDatabase } from "@/db/client";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import { DEFAULT_OG_IMAGE, SITE_NAME } from "@/site";

const CATALOG_TITLE = `Каталог — ${SITE_NAME}`;
const CATALOG_DESCRIPTION =
  "Каталог аудиокниг, подкастов и YouTube-каналов: выберите, что послушать, пока заняты руки.";

export async function generateMetadata({ searchParams }: PageProps<"/catalog">): Promise<Metadata> {
  const params = await searchParams;
  const requested = parseFilters(params);
  const filtered = isFilteredCatalog(requested);
  // A number past the end shows the last page, so the canonical address names what is shown.
  const page =
    !filtered && requested.page > 1
      ? (await searchCatalog(await sharedDatabase(), requested)).page
      : 1;
  const canonical = page > 1 ? `/catalog?page=${page}` : "/catalog";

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

export default async function CatalogPage({ searchParams }: PageProps<"/catalog">) {
  // The results are read on every request, never at build time.
  await connection();
  const params = await searchParams;
  const requested = parseFilters(params);
  const db = await sharedDatabase();
  const topics = await catalogTopics(db, requested.topic);
  // A topic that does not exist is ignored, so the list never disagrees with the dropdown.
  const known = topics.some((topic) => topic.id === requested.topic);
  const filters = known ? requested : { ...requested, topic: null };
  const result = await searchCatalog(db, filters);

  const bg = DEFAULT_COLOR;
  const ink = inkFor(bg);
  const previous = result.page > 1 ? catalogHref({ ...filters, page: result.page - 1 }) : null;
  const next =
    result.page < result.pages ? catalogHref({ ...filters, page: result.page + 1 }) : null;

  return (
    <div
      className="page"
      style={{ "--bg": bg, "--ink": ink, backgroundColor: bg } as CSSProperties}
    >
      <PageColor color={bg} />
      <SiteHeader current="catalog" />
      <main id="main" tabIndex={-1} className="browse">
        <CatalogPendingProvider>
          <div className="wrap">
            <h1>Каталог</h1>
            <CatalogControls filters={filters} topics={topics} total={result.total} />
          </div>
          <CatalogResults>
            <h2 className="sr">Результаты</h2>
            {result.entries.length > 0 ? (
              <RecordPatch entries={result.entries} />
            ) : (
              <div className="empty wrap">
                <h2>Ничего не найдено</h2>
                <p>Измените запрос или сбросьте фильтры.</p>
              </div>
            )}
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
                  <PendingLink className="link" href={next}>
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
  );
}
