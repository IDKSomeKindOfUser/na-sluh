import { librivoxChapters } from "@/books/librivox-queries";
import { type BookChapterRow, BookPlay } from "@/components/book-play";
import { sharedDatabase } from "@/db/client";
import type { Lang } from "@/i18n/lang";
import { texts } from "@/i18n/texts";
import type { Track } from "@/player/state";

async function loadBook(slug: string) {
  try {
    return await librivoxChapters(await sharedDatabase(), slug);
  } catch (error) {
    console.error(`Не удалось загрузить главы LibriVox ${slug}`, error);
    throw error;
  }
}

interface BookListenProps {
  slug: string;
  show: string;
  cover: string | null;
  color: string;
  lang: Lang;
}

/** Chapters of a LibriVox book with its own "listen here" button. */
export async function BookListen({ slug, show, cover, color, lang }: BookListenProps) {
  const book = await loadBook(slug);
  if (book === null) return null;

  const tracks: Track[] = [];
  const chapters: BookChapterRow[] = [];
  for (const chapter of book.chapters) {
    if (chapter.audioUrl === null) continue;
    tracks.push({
      id: chapter.id,
      slug,
      show,
      title: chapter.title,
      audioUrl: chapter.audioUrl,
      pageUrl: chapter.pageUrl,
      durationSeconds: chapter.durationSeconds,
      ...(cover === null ? {} : { cover }),
      color,
    });
    chapters.push({
      id: chapter.id,
      title: chapter.title,
      durationSeconds: chapter.durationSeconds,
    });
  }
  const first = tracks[0];
  if (first === undefined) return null;

  return (
    <section className="also fresh book-listen late-in" aria-label={texts(lang).record.listenHere}>
      <BookPlay
        tracks={tracks}
        chapters={chapters}
        narrator={book.narrator}
        pageUrl={first.pageUrl}
      />
    </section>
  );
}
