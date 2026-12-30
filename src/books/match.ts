/** Tells whether a catalogue book and a recording of akniga are the same work. */

const TRANSLITERATION: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "c",
  ч: "ch",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

const SITE_PREFIX = "https://akniga.org/";
const SLUG_PATTERN = /^[a-z0-9_-]+$/;
const MAX_CACHED_BOOKS = 10_000;

function normalizeWords(value: string): string[] {
  return (
    value
      .toLowerCase()
      .replace(/ё/g, "е")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function transliterateWord(word: string): string {
  let result = "";
  for (const char of word) {
    result += TRANSLITERATION[char] ?? char;
  }
  return result;
}

function transliterateWords(words: string[]): string[] {
  return words.map(transliterateWord).filter((word) => word !== "");
}

/**
 * Equal keys mean the same work. Case, "ё", punctuation and the order of the words
 * of an author's name do not matter.
 */
export function workKey(title: string, authors: string[]): string {
  const titleWords = normalizeWords(title).join(" ");
  // Co-authors are written both as one name and as several, so their words are one set.
  const authorKeys = authors
    .flatMap(normalizeWords)
    .filter((word) => word !== "и")
    .sort();
  return JSON.stringify([titleWords, authorKeys]);
}

const bookCandidates = new Map<string, Set<string>>();

function candidatesFor(title: string, authors: string[]): Set<string> {
  const cacheKey = JSON.stringify([title, authors]);
  const cached = bookCandidates.get(cacheKey);
  if (cached) return cached;

  const titleWords = transliterateWords(normalizeWords(title));
  const candidates = new Set<string>();
  const authorWordLists: string[][] = [];
  for (const author of authors) {
    const words = transliterateWords(normalizeWords(author));
    if (words.length === 0) continue;
    authorWordLists.push(words);
    candidates.add([...words, ...titleWords].join("-"));
    candidates.add([...[...words].reverse(), ...titleWords].join("-"));
  }
  if (authorWordLists.length > 1) {
    const allWords = authorWordLists.flat();
    candidates.add([...allWords, ...titleWords].join("-"));
    candidates.add([...[...allWords].reverse(), ...titleWords].join("-"));
  }
  // A shared surname: "Аркадий и Борис Стругацкие" is "strugackie-arkadiy-i-boris" on akniga.
  const [first, second] = authorWordLists;
  if (authorWordLists.length === 2 && first?.length === 1 && second?.length === 2) {
    candidates.add([second[1], first[0], "i", second[0], ...titleWords].join("-"));
  }
  if (authorWordLists.length === 0 && titleWords.length > 0) {
    candidates.add(titleWords.join("-"));
  }

  if (bookCandidates.size >= MAX_CACHED_BOOKS) bookCandidates.clear();
  bookCandidates.set(cacheKey, candidates);
  return candidates;
}

function slugFromUrl(url: string): string | null {
  if (!url.startsWith(SITE_PREFIX)) return null;
  const slug = url.slice(SITE_PREFIX.length).toLowerCase();
  return SLUG_PATTERN.test(slug) ? slug : null;
}

/**
 * True when the slug of an akniga address may belong to the book, judging by the
 * transliteration of the author and the title. Only picks candidates: the page decides.
 */
export function slugMayMatch(url: string, title: string, authors: string[]): boolean {
  const slug = slugFromUrl(url);
  if (slug === null) return false;
  const candidates = candidatesFor(title, authors);
  // akniga numbers some addresses in front or behind: "86-kuk-...", "...-malchik-2".
  const bare = slug.replace(/^\d+-/, "");
  return [slug, bare, slug.replace(/[-_]\d+$/, ""), bare.replace(/[-_]\d+$/, "")].some((form) =>
    candidates.has(form),
  );
}
