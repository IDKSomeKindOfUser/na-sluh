import { EpisodePlay } from "@/components/episode-play";
import { OutIcon } from "@/components/icons";
import { sharedDatabase } from "@/db/client";
import { formatEpisodeDuration } from "@/home/format";
import type { Lang } from "@/i18n/lang";
import { texts } from "@/i18n/texts";
import type { Track } from "@/player/state";
import { type Episode, latestEpisodes } from "@/podcasts/queries";

const DATE_FORMATS = new Map<string, Intl.DateTimeFormat>();

function dateFormat(locale: string): Intl.DateTimeFormat {
  let format = DATE_FORMATS.get(locale);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    DATE_FORMATS.set(locale, format);
  }
  return format;
}

function formatDate(date: Date, locale: string): string {
  return dateFormat(locale)
    .formatToParts(date)
    .filter((part) => part.type === "day" || part.type === "month" || part.type === "year")
    .map((part) => part.value)
    .join(" ");
}

function episodeDetails(episode: Episode, lang: Lang): string {
  const parts: string[] = [];
  if (episode.publishedAt !== null) {
    parts.push(formatDate(episode.publishedAt, texts(lang).format.dateLocale));
  }
  if (episode.durationSeconds !== null) {
    parts.push(formatEpisodeDuration(episode.durationSeconds, lang));
  }
  return parts.join(" · ");
}

async function loadEpisodes(slug: string): Promise<Episode[]> {
  try {
    return await latestEpisodes(await sharedDatabase(), slug);
  } catch (error) {
    console.error(`Не удалось загрузить свежие выпуски подкаста ${slug}`, error);
    throw error;
  }
}

export function episodeTrack(
  episode: Episode,
  { slug, show, cover, color }: { slug: string; show: string; cover: string | null; color: string },
): Track | null {
  if (episode.audioUrl === undefined) return null;
  return {
    id: episode.id,
    slug,
    show,
    title: episode.title,
    audioUrl: episode.audioUrl,
    pageUrl: episode.url,
    durationSeconds: episode.durationSeconds,
    ...(cover === null ? {} : { cover }),
    color,
  };
}

interface FreshEpisodesProps {
  slug: string;
  show: string;
  cover: string | null;
  color: string;
  lang: Lang;
}

export async function FreshEpisodes({ slug, show, cover, color, lang }: FreshEpisodesProps) {
  const t = texts(lang);
  const episodes = await loadEpisodes(slug);
  if (episodes.length === 0) return null;

  const tracks: Track[] = [];
  const trackIndex = new Map<number, number>();
  for (const episode of episodes) {
    const track = episodeTrack(episode, { slug, show, cover, color });
    if (track === null) continue;
    trackIndex.set(episode.id, tracks.length);
    tracks.push(track);
  }

  return (
    <section className="also fresh late-in" aria-labelledby="fresh-heading">
      <h2 id="fresh-heading">{t.fresh.heading}</h2>
      <ul>
        {episodes.map((episode) => {
          const details = episodeDetails(episode, lang);
          const index = trackIndex.get(episode.id);
          return (
            <li key={episode.id} className="fresh-row">
              {index === undefined ? null : (
                <EpisodePlay queue={tracks} index={index} title={episode.title} />
              )}
              <a href={episode.url} target="_blank" rel="noopener noreferrer">
                <span>
                  <span className="fresh-title" lang="ru">
                    {episode.title}
                  </span>
                  {details === "" ? null : (
                    <>
                      <span className="sr"> · </span>
                      <span className="fresh-meta">{details}</span>
                    </>
                  )}
                  <span className="sr">{t.a11y.newTabName("")}</span>
                </span>
                <OutIcon />
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
