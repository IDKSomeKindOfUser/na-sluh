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
import { texts } from "@/i18n/texts";
import { languageAlternates, ogImage, ogLocale } from "@/site";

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
  const canonicalPath = page > 1 ? `/catalog?page=${page}` : "/catalog";
  const canonical = localPath(lang, canonicalPath);
  const t = texts(lang);
  const title = t.catalog.title(t.site.name);
  const description = t.catalog.description;
  const image = ogImage(lang);

  return {
    title,
    description,
    alternates: filtered ? { canonical } : languageAlternates(lang, canonicalPath),
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      type: "website",
      locale: ogLocale(lang),
      siteName: t.site.name,
      title,
      description,
      url: canonical,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

function serverQuery(searchParams: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else {
      params.append(key, value);
    }
  }
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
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
  const t = texts(lang);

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
        <SiteHeader
          lang={lang}
          current="catalog"
          path="/catalog"
          query={serverQuery(searchParams)}
        />
        <main id="main" tabIndex={-1} className="browse">
          <CatalogPendingProvider>
            <div className="wrap">
              <h1>{t.nav.catalog}</h1>
              <CatalogControls filters={filters} topics={topics} total={result.total} />
            </div>
            <CatalogResults>
              <h2 className="sr">{t.results.heading}</h2>
              <MovingPatch entries={result.entries} seen={3} />
              {result.entries.length === 0 ? (
                <div className="empty wrap">
                  <h2>{t.catalog.emptyTitle}</h2>
                  <p>{t.catalog.emptyText}</p>
                  <Tangle />
                </div>
              ) : null}
              {result.pages > 1 ? (
                <nav className="pagination wrap" aria-label={t.catalog.pagesAria}>
                  {previous !== null ? (
                    <PendingLink className="link" href={previous}>
                      <BackIcon />
                      {t.catalog.prev}
                    </PendingLink>
                  ) : null}
                  <span>{t.catalog.pageOf(result.page, result.pages)}</span>
                  {next !== null ? (
                    <PendingLink className="link" href={next} prefetch>
                      {t.catalog.next}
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
