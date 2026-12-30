/** Feeds are foreign input: nothing in them may hang the run, lose a feed or flood the log. */

import { expect, test } from "vitest";
import { closeDatabase, openDatabase } from "@/db/client";
import { entries, topics } from "@/db/schema";
import { collectFeeds } from "@/podcasts/collect";
import { FeedError, parseDuration, parseFeed } from "@/podcasts/feed";
import { fetchFeed } from "@/podcasts/fetch";
import { planSave } from "@/podcasts/plan";

function rss(items: string, before = ""): string {
  return `${before}<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>${items}</channel></rss>`;
}

interface Fields {
  title?: string;
  guid?: string;
  link?: string;
  enclosure?: string;
  pubDate?: string;
}

function item({ title = "Выпуск", guid, link, enclosure, pubDate }: Fields): string {
  const parts = [`<title>${title}</title>`];
  if (guid !== undefined) parts.push(`<guid>${guid}</guid>`);
  if (link !== undefined) parts.push(`<link>${link}</link>`);
  if (enclosure !== undefined) parts.push(`<enclosure url="${enclosure}" type="audio/mpeg"/>`);
  parts.push(`<pubDate>${pubDate ?? "Tue, 20 Jan 2026 12:00:00 GMT"}</pubDate>`);
  return `<item>${parts.join("")}</item>`;
}

const one = item({ guid: "1", link: "https://example.org/1" });

test("много комментариев перед корнем не вешают разбор", () => {
  const started = performance.now();
  expect(parseFeed(rss(one, "<!-- a -->\n".repeat(26))).items).toHaveLength(1);
  expect(performance.now() - started).toBeLessThan(1000);
});

test("DOCTYPE перед корнем отклоняется и после комментариев", () => {
  const before = '<?xml version="1.0"?>\n<!-- a --> <!-- b -->\n<!doctype rss>\n';
  expect(() => parseFeed(rss(one, before))).toThrow(FeedError);
});

test("комментарий, начатый с <!-->, не прячет DOCTYPE", () => {
  expect(() => parseFeed(rss(one, "<!--> text --><!DOCTYPE rss>"))).toThrow(FeedError);
});

test("дважды записанный выпуск без аудиофайла остаётся одним", () => {
  const twice = item({ guid: "7", link: "https://example.org/7" });
  const feed = parseFeed(rss(twice + twice));
  expect(feed.items.map((entry) => entry.url)).toEqual(["https://example.org/7"]);
  expect(feed.skipped).toBe(0);
});

test("разные выпуски с общими guid и ссылкой берут аудиофайлы", () => {
  const shared = { guid: "g", link: "https://example.org/all" };
  const feed = parseFeed(
    rss(
      item({ ...shared, title: "Первый", enclosure: "https://example.org/1.mp3" }) +
        item({ ...shared, title: "Второй", enclosure: "https://example.org/2.mp3" }),
    ),
  );
  expect(feed.items.map((entry) => entry.url).sort()).toEqual([
    "https://example.org/1.mp3",
    "https://example.org/2.mp3",
  ]);
});

test("тысячи выпусков разбираются за секунды", () => {
  const many = Array.from({ length: 6000 }, (_, i) =>
    item({ title: `Выпуск ${i}`, guid: String(i), link: `https://example.org/${i}` }),
  ).join("");
  const started = performance.now();
  expect(parseFeed(rss(many)).items).toHaveLength(6000);
  expect(performance.now() - started).toBeLessThan(5000);
}, 120_000);

test("неправдоподобные длительность и дата считаются пустыми", () => {
  expect(parseDuration("2147483648")).toBeNull();
  expect(parseDuration("99999:00:00")).toBeNull();
  const feed = parseFeed(
    rss(item({ link: "https://example.org/1", pubDate: "+020000-01-01T00:00:00Z" })),
  );
  expect(feed.items[0]?.publishedAt).toBeNull();
});

test("нулевой байт и схема заглавными не ломают запись в базу", () => {
  const feed = parseFeed(
    rss(item({ title: "а&#0;б", guid: "x&#0;y", link: "HTTPS://Example.org/1" })),
  );
  const [entry] = feed.items;
  expect(entry?.title.includes("\0")).toBe(false);
  expect(entry?.key.includes("\0")).toBe(false);
  expect(entry?.url).toBe("https://example.org/1");
});

test("повтор виден и по новому заголовку известного выпуска", () => {
  const old = {
    id: 1,
    key: "1",
    title: "Старое имя",
    publishedAt: new Date("2026-01-01T12:00:00Z"),
    durationSeconds: 600,
    url: "https://example.org/1",
  };
  const renamed = { ...old, title: "Новое имя", episodeType: "full" as const };
  const copy = {
    ...renamed,
    key: "2",
    url: "https://example.org/2",
    publishedAt: new Date("2026-01-20T12:00:00Z"),
  };
  const plan = planSave([old], [copy, renamed], new Date("2026-02-01T12:00:00Z"));
  expect(plan.insert.map((entry) => [entry.status, entry.reason])).toEqual([["review", "repeat"]]);
});

test.each([
  "https://localhost/feed",
  "https://printer.local/feed",
  "https://127.0.0.1/feed",
  "https://169.254.169.254/latest",
  "https://[::1]/feed",
  "https://intranet/feed",
])("переадресация на внутренний адрес %s не открывается", async (location) => {
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(url);
    return new Response(null, { status: 302, headers: { location } });
  }) as unknown as typeof fetch;
  await expect(fetchFeed("https://example.com/feed", fetcher)).rejects.toThrow();
  expect(calls).toEqual(["https://example.com/feed"]);
});

test("ошибка базы попадает в отчёт без запроса и чужих данных", async () => {
  const db = await openDatabase();
  try {
    await db.insert(topics).values({ id: "shows", name: "Подкасты", position: 1 });
    await db.insert(entries).values({
      slug: "show",
      title: "Шоу",
      kind: "podcast",
      author: "Автор",
      topicId: "shows",
      activities: ["work"],
      status: "published",
    });
    const failure = Object.assign(new Error("Failed query: insert\nparams: чужой заголовок"), {
      params: ["чужой заголовок"],
      cause: new Error(`out of range\n::warning::${"я".repeat(500)}`),
    });
    const [report] = await collectFeeds(
      db,
      [{ slug: "show", url: "https://example.org/feed" }],
      () => Promise.reject(failure),
      new Date("2026-02-01T12:00:00Z"),
    );
    const message = report !== undefined && "error" in report ? report.error : "";
    expect(message).toMatch(/^out of range /);
    expect(message).not.toContain("чужой заголовок");
    expect(message).not.toContain("\n");
    expect(message.length).toBeLessThanOrEqual(200);
  } finally {
    await closeDatabase(db);
  }
});
