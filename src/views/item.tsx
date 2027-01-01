import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { type CSSProperties, cache, Fragment } from "react";
import { entryBySlug, similarTo } from "@/catalog/queries";
import { BookListen, buildBookTracks, loadBook } from "@/components/book-listen";
import { BookButton } from "@/components/book-play";
import { ChannelVideos } from "@/components/channel-videos";
import { Art } from "@/components/cover";
import { episodeTrack, FreshEpisodes } from "@/components/fresh-episodes";
import { BackIcon, OutIcon, SoundIcon } from "@/components/icons";
import { MarkButtons } from "@/components/mark-buttons";
import { PageColor } from "@/components/page-color";
import { PageTransition } from "@/components/page-transition";
import { PendingLink } from "@/components/pending-link";
import { PlayTrackButton } from "@/components/play-button";
import { RecordBlocks } from "@/components/record-blocks";
import { RecordSpin } from "@/components/record-spin";
import { SiteHeader } from "@/components/site-header";
import { loadRecording, VideoListen } from "@/components/video-listen";
import { sharedDatabase } from "@/db/client";
import { entryColor } from "@/home/drawn";
import { formatDuration, inkFor, KIND_LABELS, titleSize } from "@/home/format";
import { type Lang, localPath } from "@/i18n/lang";
import { sourceButtonLabel, sourceLabelLang } from "@/i18n/sources";
import { texts } from "@/i18n/texts";
import { sourceName, topicName } from "@/i18n/topics";
import { newestPlayableEpisode } from "@/podcasts/queries";
import { absoluteUrl, languageAlternates, ogImage, ogLocale } from "@/site";

const getEntry = cache(async (slug: string) => {
  return entryBySlug(await sharedDatabase(), slug);
});

export async function itemMetadata(lang: Lang, slug: string): Promise<Metadata> {
  const entry = await getEntry(slug);
  const t = texts(lang);
  if (entry === null) {
    return {
      title: t.item.missingTitle(t.site.name),
      robots: { index: false, follow: true },
    };
  }
  const title = t.record.titleWithSite(entry.title, t.site.name);
  const note = entry.note?.trim();
  const base = `${entry.author} · ${t.kinds[entry.kind]} · ${topicName(lang, entry.topic).text}`;
  const description = note ? `${base}. ${note}` : base;
  const canonical = localPath(lang, `/item/${entry.slug}`);
  const image =
    entry.cover === null
      ? ogImage(lang)
      : {
          url: absoluteUrl(entry.cover.src),
          width: entry.cover.width,
          height: entry.cover.height,
          alt: entry.title,
        };
  return {
    title,
    description,
    alternates: languageAlternates(lang, `/item/${entry.slug}`),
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

export async function ItemPageView({ lang, slug }: { lang: Lang; slug: string }) {
  const db = await sharedDatabase();
  const entry = await getEntry(slug);
  if (entry === null) notFound();

  const main = entry.links[0];
  if (main === undefined) notFound();

  const similar = await similarTo(db, entry);

  const bg = entryColor(entry);
  const ink = inkFor(bg);
  const size = titleSize(entry.title);
  const t = texts(lang);
  const kindLabel = t.kinds[entry.kind];
  const showAuthor = entry.author.toLowerCase() !== KIND_LABELS[entry.kind].toLowerCase();
  const activities = entry.activities.map((id) => t.activities[id].name);
  const topic = topicName(lang, entry.topic);
  const mainSource = sourceName(lang, main.source);
  const mainNarrator = main.narrator?.trim();
  const channelUrl =
    entry.kind === "youtube"
      ? entry.links.find((link) => link.source.toLowerCase() === "youtube")?.url
      : undefined;

  const [book, recording] = await Promise.all([loadBook(entry.slug), loadRecording(entry.slug)]);
  const cover = entry.cover?.src ?? null;
  const bookTracks =
    book === null
      ? null
      : buildBookTracks(book, { slug: entry.slug, show: entry.title, cover, color: bg });
  const podcastEpisode =
    entry.kind === "podcast" && entry.playable === true
      ? await newestPlayableEpisode(db, entry.slug)
      : null;
  const podcastTrack =
    podcastEpisode === null
      ? null
      : episodeTrack(podcastEpisode, { slug: entry.slug, show: entry.author, cover, color: bg });
  const playMain =
    entry.playable === true
      ? entry.kind === "podcast" && podcastTrack !== null
        ? ({ kind: "track", track: podcastTrack } as const)
        : bookTracks !== null
          ? ({ kind: "book", tracks: bookTracks.tracks } as const)
          : podcastTrack !== null
            ? ({ kind: "track", track: podcastTrack } as const)
            : null
      : null;
  const youtubeLink = playMain === null ? recording : null;
  const actionWord = main.isSearch ? t.action.search : sourceButtonLabel(lang, main.source);
  const youtubeLabel = sourceButtonLabel(lang, "YouTube");
  const namesPlatform = playMain === null && (youtubeLink !== null || !main.isSearch);
  const others =
    youtubeLink === null
      ? entry.links.slice(1)
      : entry.links.filter((link) => link.url !== youtubeLink.watchUrl);
  // The line under the main button names what that button gives, not the first link.
  const platform =
    playMain?.kind === "book"
      ? { source: sourceName(lang, "LibriVox"), narrator: book?.narrator?.trim(), paid: false }
      : youtubeLink !== null
        ? {
            source: sourceName(lang, "YouTube"),
            narrator: youtubeLink.narrator?.trim(),
            paid: false,
          }
        : {
            source: playMain === null ? mainSource : null,
            narrator: mainNarrator,
            paid: main.paid,
          };
  // The button already names the platform when it opens another site: do not repeat it here.
  const platformSource = namesPlatform ? null : platform.source;
  const showPlatform = platformSource !== null || Boolean(platform.narrator) || platform.paid;

  return (
    <PageTransition>
      <div
        className="page"
        style={{ "--bg": bg, "--ink": ink, backgroundColor: bg } as CSSProperties}
      >
        <PageColor color={bg} />
        <SiteHeader lang={lang} path={`/item/${entry.slug}`} />
        <main id="main" tabIndex={-1} className="detail">
          <div className="wrap">
            <PendingLink href={localPath(lang, "/catalog")} className="back">
              <BackIcon />
              {t.nav.catalog}
            </PendingLink>
            <article className="feature">
              <Art entry={entry} linked={false} lang={lang} />
              <RecordSpin />
              <div className={size === "" ? "copy" : `copy ${size}`}>
                <div className="meta">
                  <SoundIcon />
                  <span>{kindLabel}</span>
                  <span lang={topic.lang}>{topic.text}</span>
                  {main.durationMinutes !== null ? (
                    <span>
                      <span className="nowrap">{formatDuration(main.durationMinutes, lang)}</span>
                    </span>
                  ) : null}
                  {entry.ownerPick ? <span className="owner">{t.item.authorPick}</span> : null}
                </div>
                <h1 lang="ru">{entry.title}</h1>
                {showAuthor ? (
                  <p className="author" lang="ru">
                    {entry.author}
                  </p>
                ) : null}
                {entry.note !== null && entry.note !== "" ? (
                  <p className="note" lang="ru">
                    {entry.note}
                  </p>
                ) : null}
                {activities.length > 0 ? (
                  <p className="suited">
                    {t.item.whenListen}
                    <br />
                    <strong>{activities.join(" · ")}</strong>
                  </p>
                ) : null}
                <div className="actions">
                  {playMain !== null ? (
                    <>
                      {playMain.kind === "book" ? (
                        <BookButton tracks={playMain.tracks} />
                      ) : (
                        <PlayTrackButton track={playMain.track} />
                      )}
                      <a
                        className="link source"
                        href={main.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span className="action-label" lang={sourceLabelLang(lang, main.source)}>
                          {sourceButtonLabel(lang, main.source)}
                        </span>
                        <span className="sr">{t.a11y.newTabName("")}</span>
                        <OutIcon />
                      </a>
                    </>
                  ) : youtubeLink !== null ? (
                    <a
                      className="action"
                      href={youtubeLink.watchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t.a11y.newTabName(youtubeLabel)}
                    >
                      <span className="cap">
                        <span className="action-label">{youtubeLabel}</span>
                        <OutIcon />
                        <svg className="sound" viewBox="0 0 40 56" aria-hidden="true">
                          <path d="M6 13Q18 28 6 43" />
                          <path d="M12 5Q30 28 12 51" />
                        </svg>
                      </span>
                    </a>
                  ) : (
                    <a
                      className="action"
                      href={main.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={
                        main.isSearch
                          ? t.a11y.actionAria(actionWord, mainSource.text)
                          : t.a11y.newTabName(actionWord)
                      }
                    >
                      <span className="cap">
                        <span
                          className="action-label"
                          lang={main.isSearch ? undefined : sourceLabelLang(lang, main.source)}
                        >
                          {actionWord}
                        </span>
                        <OutIcon />
                        <svg className="sound" viewBox="0 0 40 56" aria-hidden="true">
                          <path d="M6 13Q18 28 6 43" />
                          <path d="M12 5Q30 28 12 51" />
                        </svg>
                      </span>
                    </a>
                  )}
                </div>
                {playMain === null ? (
                  <VideoListen
                    slug={entry.slug}
                    title={entry.title}
                    author={entry.author}
                    cover={cover}
                    color={bg}
                    lang={lang}
                    recording={recording}
                  />
                ) : null}
                {showPlatform ? (
                  <p className="platform">
                    {platformSource !== null ? (
                      <span lang={platformSource.lang}>{platformSource.text}</span>
                    ) : null}
                    {platform.narrator ? (
                      <>
                        {platformSource !== null ? " · " : null}
                        {t.record.narratedBy("")}
                        <span lang="ru">{platform.narrator}</span>
                      </>
                    ) : null}
                    {platform.paid ? (
                      <>
                        {platformSource !== null || platform.narrator ? " · " : null}
                        {t.record.paid}
                      </>
                    ) : null}
                  </p>
                ) : null}
                <MarkButtons slug={entry.slug} />
              </div>
            </article>
            {others.length > 0 ? (
              <section className="also" aria-labelledby="also-heading">
                <h2 id="also-heading">{t.item.elsewhereHeading}</h2>
                <ul>
                  {others.map((link) => {
                    const source = sourceName(lang, link.source);
                    const narrator = link.narrator?.trim();
                    const parts = [
                      <span key="source" lang={source.lang}>
                        {source.text}
                      </span>,
                      narrator ? (
                        <Fragment key="narrator">
                          {" · "}
                          {t.record.narratedBy("")}
                          <span lang="ru">{narrator}</span>
                        </Fragment>
                      ) : null,
                      link.durationMinutes !== null ? (
                        <Fragment key="duration">
                          {" · "}
                          <span className="nowrap">
                            {formatDuration(link.durationMinutes, lang)}
                          </span>
                        </Fragment>
                      ) : null,
                      link.paid ? (
                        <Fragment key="paid">
                          {" · "}
                          {t.record.paid}
                        </Fragment>
                      ) : null,
                    ];
                    return (
                      <li key={link.url}>
                        <a href={link.url} target="_blank" rel="noopener noreferrer">
                          <span>{parts}</span>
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
                lang={lang}
              />
            ) : null}
            {channelUrl === undefined ? null : <ChannelVideos url={channelUrl} lang={lang} />}
            <BookListen
              slug={entry.slug}
              show={entry.title}
              cover={entry.cover?.src ?? null}
              color={bg}
              lang={lang}
              book={book}
            />
          </div>
          {similar.length > 0 ? (
            <RecordBlocks heading={t.item.similarHeading} entries={similar} lang={lang} />
          ) : null}
        </main>
      </div>
    </PageTransition>
  );
}
