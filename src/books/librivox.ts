/** Reads what the LibriVox API says about one audiobook. */

export interface LibrivoxChapter {
  number: number;
  title: string;
  audioUrl: string;
  durationSeconds: number | null;
}

export interface LibrivoxBook {
  id: string;
  url: string;
  narrator: string | null;
  durationMinutes: number | null;
  chapters: LibrivoxChapter[];
}

const API_URL = "https://librivox.org/api/feed/audiobooks/";
const SITE_HOSTS = ["librivox.org"] as const;
const AUDIO_HOSTS = ["archive.org", "www.archive.org"] as const;
const MAX_NARRATORS = 3;
const CYRILLIC = /[\u0400-\u04FF]/u;
const MANY_NARRATORS = "Несколько чтецов";

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replaceAll("\0", "").replace(/\s+/g, " ").trim();
}

function parseUrl(value: unknown, hosts: readonly string[], label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`У книги LibriVox нет ${label}`);
  }
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`Неверный ${label} книги LibriVox`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Неверный ${label} книги LibriVox`);
  }
  if (!hosts.includes(url.hostname)) {
    throw new Error(`Чужой адрес в ${label} книги LibriVox`);
  }
  if (url.username !== "" || url.password !== "" || url.port !== "") {
    throw new Error(`Неверный ${label} книги LibriVox`);
  }
  url.protocol = "https:";
  return url.href;
}

function parseId(value: unknown): string {
  if (typeof value === "string") {
    const id = value.trim();
    if (id !== "") return id;
  }
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return String(value);
  }
  throw new Error("У книги LibriVox нет номера");
}

function parseSectionNumber(value: unknown): number {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && /^(0|[1-9]\d*)$/.test(value.trim())) {
    const number = Number(value.trim());
    if (Number.isSafeInteger(number)) return number;
  }
  throw new Error("У главы LibriVox нет номера");
}

function parseDurationSeconds(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
  }
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
  const seconds = Number(value.trim());
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null;
}

/** LibriVox numbers a preface 0. */
function fallbackTitle(number: number): string {
  return number === 0 ? "Вступление" : `Часть ${number}`;
}

function addNarrators(names: string[], value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const reader of value) {
    if (!isObject(reader)) continue;
    const name = cleanText(reader.display_name);
    if (name !== "" && !names.includes(name)) names.push(name);
  }
}

export function librivoxApiUrl(id: string): string {
  return `${API_URL}?id=${encodeURIComponent(id)}&format=json&extended=1`;
}

/**
 * The first book of an API answer with its chapters. A broken shape, an empty list of
 * chapters or an address outside LibriVox and archive.org throws for the whole book.
 */
export function parseLibrivoxBook(data: unknown): LibrivoxBook {
  if (!isObject(data)) throw new Error("Ответ LibriVox не является объектом");
  const books = data.books;
  if (!Array.isArray(books) || books.length === 0) {
    throw new Error("В ответе LibriVox нет книги");
  }
  const raw = books[0];
  if (!isObject(raw)) throw new Error("В ответе LibriVox нет книги");

  const id = parseId(raw.id);
  const url = parseUrl(raw.url_librivox, SITE_HOSTS, "адреса страницы");
  const sections = raw.sections;
  if (!Array.isArray(sections) || sections.length === 0) {
    throw new Error("У книги LibriVox нет глав");
  }

  const chapters: LibrivoxChapter[] = [];
  const numbers = new Set<number>();
  const narratorNames: string[] = [];
  for (const section of sections) {
    if (!isObject(section)) throw new Error("Неверная глава книги LibriVox");
    const number = parseSectionNumber(section.section_number);
    if (numbers.has(number)) {
      throw new Error(`Повтор номера главы LibriVox: ${number}`);
    }
    numbers.add(number);
    const rawTitle = cleanText(section.title);
    const title = CYRILLIC.test(rawTitle) ? rawTitle : fallbackTitle(number);
    chapters.push({
      number,
      title,
      audioUrl: parseUrl(section.listen_url, AUDIO_HOSTS, "адреса главы"),
      durationSeconds: parseDurationSeconds(section.playtime),
    });
    addNarrators(narratorNames, section.readers);
  }
  chapters.sort((a, b) => a.number - b.number);

  const narrator =
    narratorNames.length === 0
      ? null
      : narratorNames.length > MAX_NARRATORS
        ? MANY_NARRATORS
        : narratorNames.join(", ");

  let durationMinutes: number | null = null;
  if (chapters.every((chapter) => chapter.durationSeconds !== null)) {
    const totalSeconds = chapters.reduce((sum, chapter) => sum + (chapter.durationSeconds ?? 0), 0);
    if (totalSeconds > 0) durationMinutes = Math.round(totalSeconds / 60);
  }

  return { id, url, narrator, durationMinutes, chapters };
}
