import { OutIcon } from "@/components/icons";
import { formatEpisodeDuration } from "@/home/format";
import { type Lang, localPath } from "@/i18n/lang";
import { texts } from "@/i18n/texts";
import { loadChannelVideos } from "@/youtube/load";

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

function formatDate(publishedAt: string, locale: string): string {
  const date = new Date(publishedAt);
  if (Number.isNaN(date.getTime())) return "";
  return dateFormat(locale)
    .formatToParts(date)
    .filter((part) => part.type === "day" || part.type === "month" || part.type === "year")
    .map((part) => part.value)
    .join(" ");
}

export async function ChannelVideos({ url, lang }: { url: string; lang: Lang }) {
  const t = texts(lang);
  const videos = await loadChannelVideos(url);
  if (videos.length === 0) return null;

  return (
    <section className="also fresh channel-videos late-in" aria-labelledby="channel-videos-heading">
      <h2 id="channel-videos-heading">{t.channel.heading}</h2>
      <ul>
        {videos.map((video) => {
          const date = formatDate(video.publishedAt, t.format.dateLocale);
          const details = [date, formatEpisodeDuration(video.durationSeconds, lang)]
            .filter((part) => part !== "")
            .join(" · ");
          return (
            <li key={video.id} className="fresh-row">
              <a href={video.url} target="_blank" rel="noopener noreferrer">
                <span>
                  <span className="fresh-title" lang="ru">
                    {video.title}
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
      <p className="book-note">
        <span>{t.channel.youtubeList}</span>{" "}
        <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">
          {t.link.youtubeTerms}
        </a>{" "}
        <a href={localPath(lang, "/privacy")}>{t.nav.privacy}</a>
      </p>
    </section>
  );
}
