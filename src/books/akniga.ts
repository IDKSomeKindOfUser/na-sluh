/** Reads what akniga.org says about its recordings: the sitemap and the JSON-LD of a book page. */

import { XMLParser, XMLValidator } from "fast-xml-parser";

export interface SitemapPage {
  /** `https://akniga.org/<slug>`. */
  url: string;
  lastmod: Date | null;
}

export interface BookPage {
  url: string;
  title: string;
  /** As the page writes them, usually "Фамилия Имя". */
  authors: string[];
  narrators: string[];
  /** The name of the akniga section, for example "Фантастика, фэнтези". */
  genre: string | null;
  durationMinutes: number | null;
  /** False when the page says the recording needs payment or a subscription. */
  free: boolean;
  /** Set only when the page names a language other than Russian. */
  foreignLanguage?: string;
}

type XmlNode = Record<string, unknown>;

const SITE_HOST = "akniga.org";
const SITEMAP_PATH = /^\/sitemap_audiobooks_(\d+)\.xml$/;
const BOOK_PATH = /^\/[a-z0-9][a-z0-9_-]*$/;

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  isArray: (tagName: string) => tagName === "sitemap" || tagName === "url",
  htmlEntities: true,
  processEntities: {
    enabled: true,
    maxEntitySize: 1_000_000,
    maxExpansionDepth: 100,
    maxTotalExpansions: 1_000_000,
    maxExpandedLength: 10_000_000,
    maxEntityCount: 1_000_000,
  },
});

function isNode(value: unknown): value is XmlNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nodeText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(nodeText).join("");
  if (isNode(value)) {
    const text = value["#text"];
    return text === undefined ? "" : nodeText(text);
  }
  return "";
}

/**
 * A DOCTYPE counts only before the root element: descriptions may quote HTML pages.
 * Scanned by hand: a regular expression over repeated comments backtracks exponentially.
 */
function hasDoctype(source: string): boolean {
  let index = 0;
  for (;;) {
    const start = source.indexOf("<", index);
    if (start === -1 || source.slice(index, start).trim() !== "") return false;
    const [open, close] = source.startsWith("<?", start) ? ["<?", "?>"] : ["<!--", "-->"];
    if (!source.startsWith(open, start)) {
      return source.slice(start, start + 9).toUpperCase() === "<!DOCTYPE";
    }
    // The end is searched after the whole opening mark: "<!-->" does not close a comment.
    const end = source.indexOf(close, start + open.length);
    if (end === -1) return false;
    // The parser reads quotes inside <? ?> and would end it later than we do, past a DOCTYPE.
    if (open === "<?" && /["']/.test(source.slice(start, end).replace(/"[^"]*"|'[^']*'/g, ""))) {
      return true;
    }
    index = end + close.length;
  }
}

function parseXml(xml: string, errorMessage: string): XmlNode {
  const source = xml.replace(/^\uFEFF/, "");
  if (hasDoctype(source)) throw new Error(errorMessage);
  let valid: unknown;
  try {
    valid = XMLValidator.validate(source);
  } catch {
    valid = false;
  }
  if (valid !== true) throw new Error(errorMessage);

  let parsed: unknown;
  try {
    parsed = parser.parse(source);
  } catch {
    throw new Error(errorMessage);
  }
  if (!isNode(parsed)) throw new Error(errorMessage);
  return parsed;
}

function parseAudiobookSitemapUrl(value: string): { url: string; number: number } | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== SITE_HOST) return null;
  if (url.port !== "" || url.username !== "" || url.password !== "") return null;
  if (url.search !== "" || url.hash !== "") return null;
  const match = SITEMAP_PATH.exec(url.pathname);
  if (!match) return null;
  const number = Number.parseInt(match[1] ?? "", 10);
  if (!Number.isFinite(number)) return null;
  return { url: url.href, number };
}

function parseBookUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== SITE_HOST) return null;
  if (url.port !== "" || url.username !== "" || url.password !== "") return null;
  if (url.search !== "" || url.hash !== "") return null;
  if (!BOOK_PATH.test(url.pathname)) return null;
  return url.href;
}

function parseDate(value: string): Date | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getUTCFullYear();
  return year < 1970 || year > 9999 ? null : date;
}

function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replaceAll("\0", "").replace(/\s+/g, " ").trim();
}

function readNames(value: unknown): string[] {
  const entries = Array.isArray(value) ? value : [value];
  const names: string[] = [];
  for (const entry of entries) {
    const name = isNode(entry) ? cleanText(entry.name) : cleanText(entry);
    if (name !== "") names.push(name);
  }
  return names;
}

function readDurationMinutes(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!match) return null;
  const days = Number.parseInt(match[1] ?? "0", 10);
  const hours = Number.parseInt(match[2] ?? "0", 10);
  const minutes = Number.parseInt(match[3] ?? "0", 10);
  const seconds = Number.parseInt(match[4] ?? "0", 10);
  const total = days * 1440 + hours * 60 + minutes + Math.floor(seconds / 60);
  return Number.isFinite(total) && total > 0 ? total : null;
}

function findBookNode(root: unknown): XmlNode | null {
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      for (let index = current.length - 1; index >= 0; index--) stack.push(current[index]);
      continue;
    }
    if (!isNode(current)) continue;
    const type = current["@type"];
    if (type === "Book" || (Array.isArray(type) && type.includes("Book"))) return current;
    if ("@graph" in current) stack.push(current["@graph"]);
  }
  return null;
}

function readWorkExample(value: unknown): XmlNode | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (isNode(entry)) return entry;
    }
    return null;
  }
  return isNode(value) ? value : null;
}

const TYPE_ATTRIBUTE = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;

function isJsonLdScript(attributes: string): boolean {
  const match = TYPE_ATTRIBUTE.exec(attributes);
  const type = match ? (match[1] ?? match[2] ?? match[3] ?? "") : "";
  return type.trim().toLowerCase() === "application/ld+json";
}

/** Every script of a page. Linear, so a broken page cannot stall a run. */
function* scripts(html: string): Generator<{ attributes: string; body: string }> {
  const open = /<script\b([^<>]*)>/gi;
  const close = /<\/script\s*>/gi;
  for (let tag = open.exec(html); tag; tag = open.exec(html)) {
    close.lastIndex = open.lastIndex;
    const end = close.exec(html);
    if (!end) return;
    yield { attributes: tag[1] ?? "", body: html.slice(open.lastIndex, end.index) };
    open.lastIndex = close.lastIndex;
  }
}

/** Addresses of the audiobook sitemaps in the index, ordered by their number. */
export function parseSitemapIndex(xml: string): string[] {
  const parsed = parseXml(xml, "Не удалось прочитать индекс карты сайта");
  if (!("sitemapindex" in parsed)) throw new Error("Это не индекс карты сайта");
  const root = parsed.sitemapindex;
  const entries = isNode(root) && Array.isArray(root.sitemap) ? root.sitemap : [];
  const found = new Map<string, number>();
  for (const entry of entries) {
    if (!isNode(entry)) continue;
    const parsedUrl = parseAudiobookSitemapUrl(nodeText(entry.loc).trim());
    if (!parsedUrl) continue;
    found.set(parsedUrl.url, parsedUrl.number);
  }
  if (found.size === 0) throw new Error("В индексе нет карт аудиокниг");
  return [...found.entries()]
    .sort(([urlA, numberA], [urlB, numberB]) => numberA - numberB || urlA.localeCompare(urlB))
    .map(([url]) => url);
}

/** Book pages of one sitemap, in file order. */
export function parseSitemap(xml: string): SitemapPage[] {
  const parsed = parseXml(xml, "Не удалось прочитать карту сайта");
  if (!("urlset" in parsed)) throw new Error("Это не карта сайта");
  const root = parsed.urlset;
  const entries = isNode(root) && Array.isArray(root.url) ? root.url : [];
  const pages: SitemapPage[] = [];
  for (const entry of entries) {
    if (!isNode(entry)) continue;
    const url = parseBookUrl(nodeText(entry.loc).trim());
    if (url === null) continue;
    pages.push({ url, lastmod: parseDate(nodeText(entry.lastmod)) });
  }
  return pages;
}

/** A real page of a book that names nobody: tales and sagas. The collector skips it. */
export class NoAuthorError extends Error {}

/**
 * Throws when the page has no usable description of a book. With "requireAccess" it also
 * throws when the page does not say whether the recording is paid.
 */
export function parseBookPage(
  html: string,
  url: string,
  options: { requireAccess?: boolean } = {},
): BookPage {
  let book: XmlNode | null = null;
  for (const script of scripts(html)) {
    if (!isJsonLdScript(script.attributes)) continue;
    let data: unknown;
    try {
      data = JSON.parse(script.body);
    } catch {
      continue;
    }
    const found = findBookNode(data);
    if (found) {
      book = found;
      break;
    }
  }
  if (!book) throw new Error("На странице нет описания книги");

  const title = cleanText(book.name);
  if (title === "") throw new Error("У книги нет названия");
  const authors = readNames(book.author);
  if (authors.length === 0) throw new NoAuthorError("У книги нет автора");

  const example = readWorkExample(book.workExample);
  const genre = cleanText(book.genre);
  const language = cleanText(book.inLanguage) || cleanText(example?.inLanguage);
  // Paid recordings often carry no `isAccessibleForFree`, only the button that sells the rest.
  const access =
    typeof book.isAccessibleForFree === "boolean"
      ? book.isAccessibleForFree
      : /\bshop--button-buy\b/.test(html)
        ? false
        : null;
  if (options.requireAccess && access === null) {
    throw new Error("Не указано, платная ли запись");
  }

  return {
    url,
    title,
    authors,
    narrators: example ? readNames(example.readBy) : [],
    genre: genre === "" ? null : genre,
    durationMinutes: example ? readDurationMinutes(example.duration) : null,
    free: access !== false,
    ...(language !== "" && !/^ru\b/i.test(language) ? { foreignLanguage: language } : {}),
  };
}
