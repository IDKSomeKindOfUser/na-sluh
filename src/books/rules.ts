/** Which new recording of akniga may become a book of the catalogue. */

import type { entries } from "../db/schema";
import type { BookPage } from "./akniga";

export type SkipReason = "paid" | "language" | "no_narrator" | "short" | "genre";
export type BookReviewReason = "fragment" | "same_title";

export interface Shelf {
  /** An id of the `topics` table. */
  topic: string;
  kind: (typeof entries.$inferInsert)["kind"];
  sitting: "hour" | "parts";
}

export type Decision =
  | ({ action: "publish" } & Shelf)
  | ({ action: "review"; reason: BookReviewReason } & Shelf)
  | { action: "skip"; reason: SkipReason };

const audiobook = (topic: string) => ({ topic, kind: "audiobook" as const });

/** By the section name of akniga. A section that is not here is not collected. */
const SHELVES: Record<string, Pick<Shelf, "topic" | "kind">> = {
  "Фантастика, фэнтези": audiobook("fantasy"),
  "Детективы, триллеры": audiobook("detective"),
  "Роман, проза": audiobook("fic"),
  "Ужасы, мистика": audiobook("fic"),
  Классика: audiobook("classic"),
  "Психология, философия": audiobook("psychology"),
  Аудиоспектакли: { topic: "fic", kind: "audio_drama" },
  Приключения: audiobook("fic"),
  История: audiobook("hist"),
  "Научно-популярное": audiobook("sci"),
  "Юмор, сатира": audiobook("fic"),
  Бизнес: audiobook("biz"),
  "Аудиосказки и рассказы для детей": audiobook("kids"),
  // The section also holds anthologies for adults, so it is not a children's shelf.
  Сказки: audiobook("fic"),
  "Биографии, мемуары": audiobook("hist"),
  "Медицина, здоровье": audiobook("health"),
  Путешествия: audiobook("travel"),
};

const MIN_MINUTES = 60;
/** Longer than this and one sitting is not enough. */
const HOUR_MINUTES = 120;
/** Whole words only: a book of "Фрагменты" is not an excerpt. */
const EXCERPT = /(?<!\p{L})(?:фрагмент|отрывок|ознакомительн\p{L}*)(?!\p{L})/iu;

/** The rules look at the page only. A book with the same title is the collector's business. */
export function decideBook(page: BookPage): Decision {
  if (page.foreignLanguage) return { action: "skip", reason: "language" };
  if (!page.free) return { action: "skip", reason: "paid" };
  if (page.narrators.length === 0) return { action: "skip", reason: "no_narrator" };
  if (page.durationMinutes === null || page.durationMinutes < MIN_MINUTES) {
    return { action: "skip", reason: "short" };
  }
  const found =
    page.genre !== null && Object.hasOwn(SHELVES, page.genre) ? SHELVES[page.genre] : undefined;
  if (!found) return { action: "skip", reason: "genre" };
  const shelf: Shelf = {
    ...found,
    sitting: page.durationMinutes <= HOUR_MINUTES ? "hour" : "parts",
  };
  if (EXCERPT.test(page.title)) return { action: "review", reason: "fragment", ...shelf };
  return { action: "publish", ...shelf };
}
