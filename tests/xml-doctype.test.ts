/** Кавычки внутри инструкции обработки не должны прятать DOCTYPE от проверки. */

import { expect, test } from "vitest";
import { parseSitemap, parseSitemapIndex } from "@/books/akniga";
import { FeedError, parseFeed } from "@/podcasts/feed";

const HIDDEN = `<?xml version="1.0"?><?a b='?><!--' ?><!DOCTYPE x [<!ENTITY e "PWNED">]><!-- -->`;

test("лента с DOCTYPE, спрятанным за кавычкой инструкции, отклоняется", () => {
  const xml = `${HIDDEN}<rss version="2.0"><channel><item><title>&e;</title><link>https://example.org/1</link></item></channel></rss>`;
  expect(() => parseFeed(xml)).toThrow(FeedError);
});

test("карта сайта с тем же приёмом отклоняется", () => {
  expect(() => parseSitemap(`${HIDDEN}<urlset><url><loc>&e;</loc></url></urlset>`)).toThrow();
  expect(() => parseSitemapIndex(`${HIDDEN}<sitemapindex></sitemapindex>`)).toThrow();
});

test("обычные инструкции обработки с кавычками проходят", () => {
  const before = `<?xml version="1.0" encoding="UTF-8"?><?xml-stylesheet type="text/xsl" href="it's.xsl"?>`;
  const xml = `${before}<rss version="2.0"><channel><item><title>Выпуск</title><link>https://example.org/1</link></item></channel></rss>`;
  expect(parseFeed(xml).items).toHaveLength(1);
});
