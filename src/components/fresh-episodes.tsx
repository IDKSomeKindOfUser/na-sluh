import { OutIcon } from "@/components/icons";
import { sharedDatabase } from "@/db/client";
import { formatEpisodeDuration } from "@/home/format";
import { type Episode, latestEpisodes } from "@/podcasts/queries";

const DATE_FORMAT = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatDate(date: Date): string {
  return DATE_FORMAT.formatToParts(date)
    .filter((part) => part.type === "day" || part.type === "month" || part.type === "year")
    .map((part) => part.value)
    .join(" ");
}

function episodeDetails(episode: Episode): string {
  const parts: string[] = [];
  if (episode.publishedAt !== null) parts.push(formatDate(episode.publishedAt));
  if (episode.durationSeconds !== null) parts.push(formatEpisodeDuration(episode.durationSeconds));
  return parts.join(" · ");
}

async function loadEpisodes(slug: string): Promise<Episode[]> {
  try {
    return await latestEpisodes(await sharedDatabase(), slug);
  } catch (error) {
    console.error(`Не удалось загрузить свежие выпуски подкаста ${slug}`, error);
    return [];
  }
}

export async function FreshEpisodes({ slug }: { slug: string }) {
  const episodes = await loadEpisodes(slug);
  if (episodes.length === 0) return null;

  return (
    <section className="also fresh late-in" aria-labelledby="fresh-heading">
      <h2 id="fresh-heading">Свежие выпуски</h2>
      <ul>
        {episodes.map((episode) => {
          const details = episodeDetails(episode);
          const name = details === "" ? episode.title : `${episode.title} · ${details}`;
          return (
            <li key={episode.id}>
              <a
                href={episode.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${name} (в новой вкладке)`}
              >
                <span>
                  <span className="fresh-title">{episode.title}</span>
                  {details === "" ? null : <span className="fresh-meta">{details}</span>}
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
