import { type YoutubeRecording, youtubeRecording } from "@/books/youtube-queries";
import { VideoPlay } from "@/components/video-play";
import { sharedDatabase } from "@/db/client";
import type { Lang } from "@/i18n/lang";
import { texts } from "@/i18n/texts";
import type { Track } from "@/player/state";

async function loadRecording(slug: string): Promise<YoutubeRecording | null> {
  try {
    return await youtubeRecording(await sharedDatabase(), slug);
  } catch (error) {
    console.error(`Не удалось загрузить запись YouTube ${slug}`, error);
    return null;
  }
}

interface VideoListenProps {
  slug: string;
  title: string;
  author: string;
  cover: string | null;
  color: string;
  lang: Lang;
}

/** The YouTube recording of a book with its own "listen here" button. */
export async function VideoListen({ slug, title, author, cover, color, lang }: VideoListenProps) {
  const recording = await loadRecording(slug);
  if (recording === null) return null;

  const track: Track = {
    id: recording.id,
    slug,
    show: author,
    title,
    audioUrl: recording.watchUrl,
    pageUrl: recording.watchUrl,
    durationSeconds: recording.durationSeconds,
    videoId: recording.videoId,
    ...(cover === null ? {} : { cover }),
    color,
  };

  return (
    <section className="also fresh book-listen late-in" aria-label={texts(lang).record.listenHere}>
      <VideoPlay track={track} />
    </section>
  );
}
