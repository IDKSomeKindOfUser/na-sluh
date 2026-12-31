import { OutIcon } from "@/components/icons";
import { formatEpisodeDuration } from "@/home/format";
import { type Lang, localPath } from "@/i18n/lang";
import { loadChannelVideos } from "@/youtube/load";

const DATE_FORMAT = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatDate(publishedAt: string): string {
  const date = new Date(publishedAt);
  if (Number.isNaN(date.getTime())) return "";
  return DATE_FORMAT.formatToParts(date)
    .filter((part) => part.type === "day" || part.type === "month" || part.type === "year")
    .map((part) => part.value)
    .join(" ");
}

export async function ChannelVideos({ url, lang }: { url: string; lang: Lang }) {
  const videos = await loadChannelVideos(url);
  if (videos.length === 0) return null;

  return (
    <section className="also fresh channel-videos late-in" aria-labelledby="channel-videos-heading">
      <h2 id="channel-videos-heading">Свежие видео</h2>
      <ul>
        {videos.map((video) => {
          const date = formatDate(video.publishedAt);
          const details = [date, formatEpisodeDuration(video.durationSeconds)]
            .filter((part) => part !== "")
            .join(" · ");
          const name = details === "" ? video.title : `${video.title} · ${details}`;
          return (
            <li key={video.id} className="fresh-row">
              <a
                href={video.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${name} (в новой вкладке)`}
              >
                <span>
                  <span className="fresh-title">{video.title}</span>
                  {details === "" ? null : <span className="fresh-meta">{details}</span>}
                </span>
                <OutIcon />
              </a>
            </li>
          );
        })}
      </ul>
      <p className="book-note">
        <span>Список с YouTube.</span>{" "}
        <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">
          Условия YouTube
        </a>{" "}
        <a href={localPath(lang, "/privacy")}>Конфиденциальность</a>
      </p>
    </section>
  );
}
