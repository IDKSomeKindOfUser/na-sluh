import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { type CSSProperties, cache } from "react";
import { entryBySlug, similarTo, sitemapEntries } from "@/catalog/queries";
import { BookListen } from "@/components/book-listen";
import { ChannelVideos } from "@/components/channel-videos";
import { Art } from "@/components/cover";
import { FreshEpisodes } from "@/components/fresh-episodes";
import { BackIcon, OutIcon, SoundIcon } from "@/components/icons";
import { MarkButtons } from "@/components/mark-buttons";
import { PageColor } from "@/components/page-color";
import { PageTransition } from "@/components/page-transition";
import { PendingLink } from "@/components/pending-link";
import { RecordBlocks } from "@/components/record-blocks";
import { RecordSpin } from "@/components/record-spin";
import { SiteHeader } from "@/components/site-header";
import { VideoListen } from "@/components/video-listen";
import { sharedDatabase } from "@/db/client";
import { entryColor } from "@/home/drawn";
import { formatDuration, inkFor, KIND_LABELS, titleSize } from "@/home/format";
import { ACTIVITIES } from "@/home/recommend";
import { absoluteUrl, DEFAULT_OG_IMAGE, SITE_NAME } from "@/site";

export const revalidate = 3600;

const getEntry = cache(async (slug: string) => {
  return entryBySlug(await sharedDatabase(), slug);
});

// Links load records ahead only when the build has drawn at least one of them.
export async function generateStaticParams() {
  const slugs = await sitemapEntries(await sharedDatabase());
  return slugs.slice(0, 300).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/item/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const entry = await getEntry(slug);
  if (entry === null) {
    return {
      title: `Такой записи нет — ${SITE_NAME}`,
      robots: { index: false, follow: true },
    };
  }
  const title = `${entry.title} — ${SITE_NAME}`;
  const note = entry.note?.trim();
  const base = `${entry.author} · ${KIND_LABELS[entry.kind]} · ${entry.topic}`;
  const description = note ? `${base}. ${note}` : base;
  const canonical = `/item/${entry.slug}`;
  const image =
    entry.cover === null
      ? DEFAULT_OG_IMAGE
      : {
          url: absoluteUrl(entry.cover.src),
          width: entry.cover.width,
          height: entry.cover.height,
          alt: entry.title,
        };
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      locale: "ru_RU",
      siteName: SITE_NAME,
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

export default async function ItemPage({ params }: PageProps<"/item/[slug]">) {
  const { slug } = await params;
  const db = await sharedDatabase();
  const entry = await getEntry(slug);
  if (entry === null) notFound();

  const main = entry.links[0];
  if (main === undefined) notFound();

  const similar = await similarTo(db, entry);

  const bg = entryColor(entry);
  const ink = inkFor(bg);
  const size = titleSize(entry.title);
  const kindLabel = KIND_LABELS[entry.kind];
  const showAuthor = entry.author.toLowerCase() !== kindLabel.toLowerCase();
  const activities = entry.activities.flatMap((id) => {
    const name = ACTIVITIES.find((item) => item.id === id)?.name;
    return name === undefined ? [] : [name];
  });
  const actionWord = main.isSearch ? "Искать" : "Где слушать";
  const mainParts = [main.source];
  const mainNarrator = main.narrator?.trim();
  if (mainNarrator) mainParts.push(`читает ${mainNarrator}`);
  if (main.paid) mainParts.push("платно");
  const others = entry.links.slice(1);
  const channelUrl =
    entry.kind === "youtube"
      ? entry.links.find((link) => link.source.toLowerCase() === "youtube")?.url
      : undefined;

  return (
    <PageTransition>
      <div
        className="page"
        style={{ "--bg": bg, "--ink": ink, backgroundColor: bg } as CSSProperties}
      >
        <PageColor color={bg} />
        <SiteHeader />
        <main id="main" tabIndex={-1} className="detail">
          <div className="wrap">
            <PendingLink href="/catalog" className="back">
              <BackIcon />
              Каталог
            </PendingLink>
            <article className="feature">
              <Art entry={entry} linked={false} />
              <RecordSpin />
              <div className={size === "" ? "copy" : `copy ${size}`}>
                <div className="meta">
                  <SoundIcon />
                  <span>{kindLabel}</span>
                  <span>{entry.topic}</span>
                  {main.durationMinutes !== null ? (
                    <span>
                      <span className="nowrap">{formatDuration(main.durationMinutes)}</span>
                    </span>
                  ) : null}
                  {entry.ownerPick ? <span className="owner">Выбор автора</span> : null}
                </div>
                <h1>{entry.title}</h1>
                {showAuthor ? <p className="author">{entry.author}</p> : null}
                {entry.note !== null && entry.note !== "" ? (
                  <p className="note">{entry.note}</p>
                ) : null}
                {activities.length > 0 ? (
                  <p className="suited">
                    Когда слушать
                    <br />
                    <strong>{activities.join(" · ")}</strong>
                  </p>
                ) : null}
                <div className="actions">
                  <a
                    className="action"
                    href={main.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${actionWord} · ${main.source} (в новой вкладке)`}
                  >
                    <span className="cap">
                      {actionWord}
                      <OutIcon />
                      <svg className="sound" viewBox="0 0 40 56" aria-hidden="true">
                        <path d="M6 13Q18 28 6 43" />
                        <path d="M12 5Q30 28 12 51" />
                      </svg>
                    </span>
                  </a>
                </div>
                <p className="platform">{mainParts.join(" · ")}</p>
                <MarkButtons slug={entry.slug} />
              </div>
            </article>
            {others.length > 0 ? (
              <section className="also" aria-labelledby="also-heading">
                <h2 id="also-heading">Где ещё</h2>
                <ul>
                  {others.map((link) => {
                    const parts = [link.source];
                    const narrator = link.narrator?.trim();
                    if (narrator) parts.push(`читает ${narrator}`);
                    return (
                      <li key={link.url}>
                        <a href={link.url} target="_blank" rel="noopener noreferrer">
                          <span>
                            {parts.join(" · ")}
                            {link.durationMinutes !== null ? (
                              <>
                                {" · "}
                                <span className="nowrap">
                                  {formatDuration(link.durationMinutes)}
                                </span>
                              </>
                            ) : null}
                            {link.paid ? " · платно" : ""}
                          </span>
                          <OutIcon />
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            {entry.kind === "podcast" ? (
              <FreshEpisodes
                slug={entry.slug}
                show={entry.author}
                cover={entry.cover?.src ?? null}
                color={bg}
              />
            ) : null}
            {channelUrl === undefined ? null : <ChannelVideos url={channelUrl} />}
            <BookListen
              slug={entry.slug}
              show={entry.title}
              cover={entry.cover?.src ?? null}
              color={bg}
            />
            <VideoListen
              slug={entry.slug}
              title={entry.title}
              author={entry.author}
              cover={entry.cover?.src ?? null}
              color={bg}
            />
          </div>
          {similar.length > 0 ? <RecordBlocks heading="Похожее" entries={similar} /> : null}
        </main>
      </div>
    </PageTransition>
  );
}
