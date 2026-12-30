/** The list of collected feeds: only podcasts of the catalogue and never a host that forbids it. */

import { expect, test } from "vitest";
import type { CoverFacts, LegacyItem, LinkFacts } from "@/catalog/legacy";
import { prepareLegacy } from "@/catalog/legacy";
import coversJson from "../data/covers.json";
import itemsJson from "../data/legacy-items.json";
import linkFactsJson from "../data/link-facts.json";
import feeds from "../data/podcast-feeds.json";

const catalogue = prepareLegacy({
  items: itemsJson as LegacyItem[],
  covers: coversJson as Record<string, CoverFacts>,
  linkFacts: linkFactsJson as Record<string, LinkFacts>,
});

test("каждая лента принадлежит подкасту из каталога и записана один раз", () => {
  const podcasts = new Set(
    catalogue.filter(({ entry }) => entry.kind === "podcast").map(({ entry }) => entry.slug),
  );
  for (const feed of feeds) expect(podcasts, feed.slug).toContain(feed.slug);
  expect(new Set(feeds.map((feed) => feed.slug)).size).toBe(feeds.length);
  expect(new Set(feeds.map((feed) => feed.url)).size).toBe(feeds.length);
});

test("у каждой ленты адрес https и запись об условиях площадки", () => {
  for (const feed of feeds) {
    expect(feed.url, feed.slug).toMatch(/^https:\/\//);
    expect(feed.terms.trim(), feed.slug).not.toBe("");
  }
});

test("площадки с прямым запретом автоматического сбора не собираются", () => {
  for (const feed of feeds) {
    expect(new URL(feed.url).hostname, feed.slug).not.toMatch(/(simplecast\.com|kg-portal\.ru)$/);
  }
});
