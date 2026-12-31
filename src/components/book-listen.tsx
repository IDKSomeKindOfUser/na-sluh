import { type LibrivoxChapters, librivoxChapters } from "@/books/librivox-queries";
import { type BookChapterRow, BookPlay } from "@/components/book-play";
import { sharedDatabase } from "@/db/client";
import type { Lang } from "@/i18n/lang";
import { texts } from "@/i18n/texts";
import type { Track } from "@/player/state";

export async function loadBook(slug: string): Promise<LibrivoxChapters | null> {
  try {
    return await librivoxChapters(await sharedDatabase(), slug);
  } catch (error) {
    console.error(`Не удалось загрузить главы LibriVox ${slug}`, error);
    throw error;
  }
}

interface BookSource {
  slug: string;
  show: string;
  cover: string | null;
  color: string;
}

export interface BookTracks {
  tracks: Track[];
  chapters: BookChapterRow[];
  pageUrl: string;
}

export function buildBookTracks(
  book: LibrivoxChapters,
  { slug, show, cover, color }: BookSource,
): BookTracks | null {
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
  return { tracks, chapters, pageUrl: first.pageUrl };
}

interface BookListenProps extends BookSource {
  lang: Lang;
  book?: LibrivoxChapters | null;
}

/** Chapters and source note of a LibriVox book. The main button lives by the title. */
export async function BookListen({ slug, show, cover, color, lang, book }: BookListenProps) {
  const loaded = book === undefined ? await loadBook(slug) : book;
  if (loaded === null) return null;

  const built = buildBookTracks(loaded, { slug, show, cover, color });
  if (built === null) return null;

  return (
    <section className="also fresh book-listen late-in" aria-label={texts(lang).record.listenHere}>
      <BookPlay
        tracks={built.tracks}
        chapters={built.chapters}
        narrator={loaded.narrator}
        pageUrl={built.pageUrl}
      />
    </section>
  );
}
