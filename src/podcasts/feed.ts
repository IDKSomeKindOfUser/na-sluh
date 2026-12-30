/** Reads one podcast RSS feed. Pure: the caller downloads the text. */

import { XMLParser, XMLValidator } from "fast-xml-parser";

export type EpisodeType = "full" | "trailer" | "bonus";

export interface FeedItem {
  /** Identity of the episode inside its show: the guid, otherwise the address. */
  key: string;
  title: string;
  publishedAt: Date | null;
  durationSeconds: number | null;
  /** The https page of the episode, otherwise the https address of its audio file. */
  url: string;
  episodeType: EpisodeType;
}

export interface ParsedFeed {
  /** Newest first, items without a date last. */
  items: FeedItem[];
  /** Items left out: no title or no https address. Duplicates are not counted here. */
  skipped: number;
}

/** The whole feed cannot be read. */
export class FeedError extends Error {
  override name = "FeedError";
}

const MAX_TITLE_LENGTH = 300;
const DAY_MS = 86_400_000;
/** Only a declaration before the root element counts: descriptions may quote HTML pages. */
const DOCTYPE_BEFORE_ROOT = /^\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*)*<!DOCTYPE/i;

type XmlNode = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  isArray: (tagName: string) => tagName === "item",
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

function attribute(node: unknown, name: string): string {
  if (Array.isArray(node)) {
    for (const entry of node) {
      const value = attribute(entry, name);
      if (value !== "") return value;
    }
    return "";
  }
  if (!isNode(node)) return "";
  const value = node[`@_${name}`];
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function cleanTitle(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_LENGTH);
}

function parseDate(value: string): Date | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseHttpsUrl(value: string): URL | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function isSiteRoot(url: URL): boolean {
  return (url.pathname === "" || url.pathname === "/") && url.search === "";
}

function utcDay(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

function compareNewestFirst(a: FeedItem, b: FeedItem): number {
  if (a.publishedAt === null && b.publishedAt === null) return 0;
  if (a.publishedAt === null) return 1;
  if (b.publishedAt === null) return -1;
  return b.publishedAt.getTime() - a.publishedAt.getTime();
}

function isDuplicate(kept: FeedItem, item: FeedItem): boolean {
  if (kept.key === item.key || kept.url === item.url) return true;
  if (kept.publishedAt === null || item.publishedAt === null) return false;
  return (
    normalizeTitle(kept.title) === normalizeTitle(item.title) &&
    utcDay(kept.publishedAt) === utcDay(item.publishedAt)
  );
}

interface RawItem {
  title: string;
  link: string;
  enclosure: string;
  guid: string;
  publishedAt: Date | null;
  durationSeconds: number | null;
  episodeType: EpisodeType;
}

function readEpisodeType(value: string): EpisodeType {
  const type = value.trim().toLowerCase();
  if (type === "trailer" || type === "bonus") return type;
  return "full";
}

function readRawItem(node: XmlNode): RawItem {
  return {
    title: cleanTitle(nodeText(node.title)),
    link: nodeText(node.link).trim(),
    enclosure: attribute(node.enclosure, "url").trim(),
    guid: nodeText(node.guid).trim(),
    publishedAt: parseDate(nodeText(node.pubDate)),
    durationSeconds: parseDuration(nodeText(node["itunes:duration"])),
    episodeType: readEpisodeType(nodeText(node["itunes:episodeType"])),
  };
}

export function parseFeed(xml: string): ParsedFeed {
  const source = xml.replace(/^\uFEFF/, "");
  if (DOCTYPE_BEFORE_ROOT.test(source)) {
    throw new FeedError("DOCTYPE declarations are not supported");
  }
  if (XMLValidator.validate(source) !== true) {
    throw new FeedError("Invalid XML");
  }

  let parsed: unknown;
  try {
    parsed = parser.parse(source);
  } catch {
    throw new FeedError("Invalid XML");
  }

  const rss = isNode(parsed) ? parsed.rss : undefined;
  if (!isNode(rss) || !("channel" in rss)) {
    throw new FeedError("No RSS channel");
  }
  const channel = rss.channel;
  const rawNodes = isNode(channel) && Array.isArray(channel.item) ? channel.item : [];
  const rawItems = rawNodes.filter(isNode).map(readRawItem);

  const linkCounts = new Map<string, number>();
  for (const raw of rawItems) {
    if (raw.link === "") continue;
    linkCounts.set(raw.link, (linkCounts.get(raw.link) ?? 0) + 1);
  }

  let skipped = 0;
  const resolved: { raw: RawItem; url: string }[] = [];
  for (const raw of rawItems) {
    if (raw.title === "") {
      skipped++;
      continue;
    }
    const linkUrl = parseHttpsUrl(raw.link);
    const linkAllowed =
      linkUrl !== null && !isSiteRoot(linkUrl) && (linkCounts.get(raw.link) ?? 0) === 1;
    const url = linkAllowed ? raw.link : parseHttpsUrl(raw.enclosure) !== null ? raw.enclosure : "";
    if (url === "") {
      skipped++;
      continue;
    }
    resolved.push({ raw, url });
  }

  const guidUrls = new Map<string, Set<string>>();
  for (const { raw, url } of resolved) {
    if (raw.guid === "") continue;
    const urls = guidUrls.get(raw.guid) ?? new Set<string>();
    urls.add(url);
    guidUrls.set(raw.guid, urls);
  }

  const items = resolved.map(({ raw, url }): FeedItem => {
    const guidShared = raw.guid !== "" && (guidUrls.get(raw.guid)?.size ?? 0) > 1;
    return {
      key: raw.guid === "" || guidShared ? url : raw.guid,
      title: raw.title,
      publishedAt: raw.publishedAt,
      durationSeconds: raw.durationSeconds,
      url,
      episodeType: raw.episodeType,
    };
  });

  items.sort(compareNewestFirst);
  const unique: FeedItem[] = [];
  for (const item of items) {
    if (unique.some((kept) => isDuplicate(kept, item))) continue;
    unique.push(item);
  }

  return { items: unique, skipped };
}

/** Seconds from "2121", "83:49" or "1:54:33". Null for anything else and for zero. */
export function parseDuration(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(?::\d+)?(?::\d+)?$/.test(trimmed)) return null;
  const parts = trimmed.split(":").map((part) => Number.parseInt(part, 10));
  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  if (parts.length === 1) {
    seconds = parts[0] ?? 0;
  } else if (parts.length === 2) {
    minutes = parts[0] ?? 0;
    seconds = parts[1] ?? 0;
    if (seconds >= 60) return null;
  } else if (parts.length === 3) {
    hours = parts[0] ?? 0;
    minutes = parts[1] ?? 0;
    seconds = parts[2] ?? 0;
    if (minutes >= 60 || seconds >= 60) return null;
  } else {
    return null;
  }
  const total = hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(total) && total > 0 ? total : null;
}

/** A title for comparing: case, "ё", punctuation and spacing do not matter. */
export function normalizeTitle(title: string): string {
  const words = title
    .toLowerCase()
    .replace(/ё/g, "е")
    .match(/[\p{L}\p{N}]+/gu);
  return words ? words.join(" ") : "";
}
