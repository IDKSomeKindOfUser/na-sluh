import { type YoutubeRecording, youtubeRecording } from "@/books/youtube-queries";
import { sharedDatabase } from "@/db/client";
import type { Lang } from "@/i18n/lang";
import { texts } from "@/i18n/texts";

export async function loadRecording(slug: string): Promise<YoutubeRecording | null> {
  try {
    return await youtubeRecording(await sharedDatabase(), slug);
  } catch (error) {
    console.error(`Не удалось загрузить запись YouTube ${slug}`, error);
    throw error;
  }
}

interface VideoListenProps {
  slug: string;
  title: string;
  author: string;
  cover: string | null;
  color: string;
  lang: Lang;
  recording?: YoutubeRecording | null;
}

/**
 * The note under a book whose recording is on the publisher's YouTube channel.
 * The recording itself opens on YouTube; nothing is embedded here.
 */
export async function VideoListen({ slug, lang, recording }: VideoListenProps) {
  const loaded = recording === undefined ? await loadRecording(slug) : recording;
  if (loaded === null) return null;

  return <p className="book-note video-note">{texts(lang).record.youtubeNote}</p>;
}
