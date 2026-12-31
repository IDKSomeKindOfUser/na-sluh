import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { FeedError, normalizeTitle, parseDuration, parseFeed } from "@/podcasts/feed";

function rss(...items: string[]) {
  return `<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
    <channel>${items.map((body) => `<item>${body}</item>`).join("")}</channel>
  </rss>`;
}

function fixture(name: string) {
  return parseFeed(readFileSync(`tests/fixtures/feeds/${name}.xml`, "utf8"));
}

test.each([
  ["2121", 2121],
  ["83:49", 5029],
  ["1:54:33", 6873],
  ["00:19:55", 1195],
  ["  2:03  ", 123],
  ["0", null],
  ["00:00:00", null],
  ["", null],
  ["abc", null],
  ["-5", null],
  ["1:2:3:4", null],
] as const)("длительность «%s» в секундах", (value, seconds) => {
  expect(parseDuration(value)).toBe(seconds);
});

test("при сравнении заголовков учитываются слова и цифры", () => {
  const title = normalizeTitle("«Ёж» —  Выпуск...  1");
  expect(title).toBe(normalizeTitle(' "еж" - выпуск 1 '));
  expect(title).not.toBe(normalizeTitle("Еж выпуск 2"));
  expect(title).not.toBe(normalizeTitle("Еж эпизод 1"));
});

test("пустой канал читается без пропусков", () => {
  expect(parseFeed(rss())).toEqual({ items: [], skipped: 0 });
});

test.each([
  "",
  "<html><body>Ошибка</body></html>",
  "<rss><channel><item><title>Обрыв",
  '<rss version="2.0"/>',
  "<feed><channel/></feed>",
])("ошибка чтения ленты «%s»", (xml) => {
  expect(() => parseFeed(xml)).toThrow(FeedError);
});

test("заголовки из CDATA и текста, сущности, пробелы и предел в 300 символов", () => {
  const { items } = parseFeed(
    rss(
      "<title><![CDATA[  А & Б\n  <три>  ]]></title><link>https://example.org/a</link>",
      "<title>  &quot;А&amp;Б&quot;  &#8212; &#x401; </title><link>https://example.org/b</link>",
      `<title>  ${"я".repeat(300)}лишнее</title><link>https://example.org/c</link>`,
    ),
  );
  expect(items.map((item) => item.title)).toEqual(
    expect.arrayContaining(["А & Б <три>", '"А&Б" — Ё', "я".repeat(300)]),
  );
});

test("тысячи сущностей в одной ленте", () => {
  const { items } = parseFeed(
    rss(
      `<description>${"&amp; &#8212; ".repeat(5000)}</description>
    <title>А &amp; Б &#8212; В</title><link>https://example.org/a</link>`,
    ),
  );
  expect(items[0]?.title).toBe("А & Б — В");
});

test.each([
  'SYSTEM "data:text/plain,подмена"',
  '"подмена"',
])("DOCTYPE не раскрывает сущность %s", (declaration) => {
  const xml =
    `<!DOCTYPE rss [<!ENTITY injected ${declaration}>]>` +
    rss("<title>Выпуск &injected;</title><link>https://example.org/a</link>");
  let result: ReturnType<typeof parseFeed>;
  try {
    result = parseFeed(xml);
  } catch (error) {
    expect(error).toBeInstanceOf(FeedError);
    return;
  }
  expect(result.items[0]?.title ?? "").not.toContain("подмена");
});

test("ссылка на выпуск приоритетнее аудио, главная с запросом допустима", () => {
  const { items, skipped } = parseFeed(
    rss(
      '<title>Первый</title><guid>  номер 1  </guid><link>https://example.org/?id=1</link><enclosure url="https://example.org/a.mp3"/>',
      '<title>Второй</title><link>https://example.org/2</link><enclosure url="http://example.org/b.mp3"/>',
    ),
  );
  expect(skipped).toBe(0);
  expect(items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ key: "номер 1", url: "https://example.org/?id=1" }),
      expect.objectContaining({ key: "https://example.org/2", url: "https://example.org/2" }),
    ]),
  );
});

test("для общей ссылки, главной и HTTP берётся HTTPS-адрес аудио", () => {
  const links = [
    "https://example.org/show",
    "https://example.org/show",
    "https://example.org",
    "https://example.org/",
    "http://example.org/5",
  ];
  const { items, skipped } = parseFeed(
    rss(
      ...links.map(
        (link, index) =>
          `<title>Выпуск ${index}</title><link>${link}</link><enclosure url="https://example.org/${index}.mp3"/>`,
      ),
    ),
  );
  expect(skipped).toBe(0);
  expect(items.map((item) => item.url).sort()).toEqual(
    links.map((_, index) => `https://example.org/${index}.mp3`),
  );
});

test("пропуски без заголовка или безопасного адреса считаются по выпускам", () => {
  expect(
    parseFeed(
      rss(
        "<link>https://example.org/a</link>",
        "<title>  </title><link>https://example.org/b</link>",
        "<title>Без ссылки</title>",
        '<title>HTTP</title><link>http://example.org/a</link><enclosure url="http://example.org/a.mp3"/>',
        "<title>Главная</title><link>https://example.org/</link>",
        '<title>Оба поля отсутствуют</title><enclosure url="http://example.org/b.mp3"/>',
      ),
    ),
  ).toEqual({ items: [], skipped: 6 });
});

test("общий guid разных выпусков заменяется адресом у каждого", () => {
  const { items, skipped } = parseFeed(
    rss(
      "<title>Первый</title><guid>общий</guid><link>https://example.org/1</link>",
      "<title>Второй</title><guid> общий </guid><link>https://example.org/2</link>",
      "<title>Третий</title><guid> </guid><link>https://example.org/3</link>",
    ),
  );
  expect(skipped).toBe(0);
  expect(items.map((item) => item.key).sort()).toEqual([
    "https://example.org/1",
    "https://example.org/2",
    "https://example.org/3",
  ]);
});

test("даты с часовыми поясами, неизвестные поля и порядок от новых к старым", () => {
  const { items } = parseFeed(
    rss(
      "<title>Без даты</title><link>https://example.org/a</link>",
      "<title>Первый</title><link>https://example.org/b</link><pubDate>01 Jan 2026 01:00:00 +0300</pubDate><itunes:episodeType>TrAiLeR</itunes:episodeType>",
      "<title>Третий</title><link>https://example.org/c</link><pubDate>01 Jan 2026 01:00:00 UTC</pubDate><itunes:episodeType>BONUS</itunes:episodeType><itunes:duration>  2121 </itunes:duration>",
      "<title>Второй</title><link>https://example.org/d</link><pubDate>01 Jan 2026 00:00:00 GMT</pubDate><itunes:episodeType>other</itunes:episodeType>",
      "<title>Ошибка</title><link>https://example.org/e</link><pubDate>неизвестно</pubDate><itunes:duration>abc</itunes:duration>",
    ),
  );
  expect(items.slice(0, 3)).toMatchObject([
    {
      title: "Третий",
      publishedAt: new Date("2026-01-01T01:00:00Z"),
      episodeType: "bonus",
      durationSeconds: 2121,
    },
    {
      title: "Второй",
      publishedAt: new Date("2026-01-01T00:00:00Z"),
      episodeType: "full",
      durationSeconds: null,
    },
    { title: "Первый", publishedAt: new Date("2025-12-31T22:00:00Z"), episodeType: "trailer" },
  ]);
  expect(
    items
      .slice(3)
      .map((item) => item.title)
      .sort(),
  ).toEqual(["Без даты", "Ошибка"]);
  for (const item of items.slice(3)) {
    expect(item).toMatchObject({ publishedAt: null, durationSeconds: null, episodeType: "full" });
  }
});

test("при совпадении ключа или адреса остаётся самый новый выпуск", () => {
  const { items, skipped } = parseFeed(
    rss(
      '<title>Старый</title><guid>а</guid><enclosure url="https://example.org/a.mp3"/><pubDate>01 Jan 2026 00:00:00 GMT</pubDate>',
      '<title>Другой ключ</title><guid>б</guid><enclosure url="https://example.org/a.mp3"/><pubDate>02 Jan 2026 00:00:00 GMT</pubDate>',
      '<title>Новый</title><guid>а</guid><enclosure url="https://example.org/a.mp3"/><pubDate>03 Jan 2026 00:00:00 GMT</pubDate>',
    ),
  );
  expect(skipped).toBe(0);
  expect(items).toMatchObject([{ title: "Новый", key: "а" }]);
});

test("заголовки сравниваются в пределах дня UTC и только при известной дате", () => {
  const { items, skipped } = parseFeed(
    rss(
      "<title>Ёж</title><link>https://example.org/a</link><pubDate>02 Jan 2026 01:00:00 +0300</pubDate>",
      "<title>Еж</title><link>https://example.org/b</link><pubDate>02 Jan 2026 00:01:00 GMT</pubDate>",
      "<title>«ЕЖ»</title><link>https://example.org/c</link><pubDate>01 Jan 2026 23:00:00 GMT</pubDate>",
      "<title>Ёж</title><link>https://example.org/d</link>",
      "<title>Ёж</title><link>https://example.org/e</link>",
    ),
  );
  expect(skipped).toBe(0);
  expect(items.map((item) => item.title)).toEqual(["Еж", "«ЕЖ»", "Ёж", "Ёж"]);
});

test("feedburner: страница выпуска и длительность", () => {
  expect(fixture("feedburner").items[0]).toMatchObject({
    url: "https://kdicast.com/e/453-ne-slop-a-igra-solo-razrabotka-salt-and-soil-na-ii-agentah/",
    durationSeconds: 6873,
  });
});

test("few-links: повтор не считается пропуском, редкая ссылка на курс сохраняется", () => {
  const { items, skipped } = fixture("few-links");
  expect(items).toHaveLength(4);
  expect(skipped).toBe(0);
  expect(items[0]).toMatchObject({ key: "podcast-other-158", durationSeconds: 619 });
  expect(items[2]?.url).toBe("https://arzamas.academy/courses/232/1");
});

test("mave: ключ и страница выпуска", () => {
  expect(fixture("mave").items[0]).toMatchObject({
    key: "aa4470f7-8d9e-459c-ba3d-f241b7d3132b",
    url: "https://neyronki.mave.digital/ep-33",
    durationSeconds: 348,
  });
});

test("no-duration: длительность отсутствует", () => {
  expect(fixture("no-duration").items[0]).toMatchObject({
    url: "https://radio-t.com/p/2026/12/26/podcast-1044/",
    durationSeconds: null,
  });
});

test("no-links: адрес аудио", () => {
  const { items } = fixture("no-links");
  expect(items).toHaveLength(3);
  expect(items).toContainEqual(
    expect.objectContaining({
      url: "https://media.kg-portal.ru/games/g/gamingpodcast/trailers/gamingpodcast_audio01_xboxone.mp3",
    }),
  );
});

test("podster: минуты больше 59 и трейлер", () => {
  const { items } = fixture("podster");
  expect(items[0]).toMatchObject({
    durationSeconds: 5029,
    publishedAt: new Date("2026-12-08T11:33:38Z"),
  });
  expect(items[3]).toMatchObject({ episodeType: "trailer", durationSeconds: 124 });
});

test("shared-link: вместо главной сохраняется адрес аудио с параметрами", () => {
  expect(fixture("shared-link").items).toContainEqual(
    expect.objectContaining({
      url: "https://cdn.simplecast.com/audio/bb6a4397-92a6-4db6-ad0d-cababd5ac3e5/episodes/5df33610-afdd-406d-a057-7477fbf46106/audio/0f339854-4c9b-43bb-b2d7-4fd1640be785/default_tc.mp3?aid=rss_feed&feed=syOvCl_n",
      durationSeconds: 1195,
    }),
  );
});

test("transistor: бонусный выпуск", () => {
  expect(fixture("transistor").items[3]).toMatchObject({
    url: "https://share.transistor.fm/s/629dd938",
    episodeType: "bonus",
    durationSeconds: 1873,
  });
});

test("вложение не со звуком не становится аудио выпуска", () => {
  const { items } = parseFeed(
    rss(
      '<title>Конспект</title><link>https://example.org/1</link><enclosure url="https://example.org/a.pdf" type="application/pdf"/>',
      '<title>Картинка</title><link>https://example.org/2</link><enclosure url="https://example.org/a.jpg" type="image/jpeg"/>',
      '<title>Без типа</title><link>https://example.org/3</link><enclosure url="https://example.org/3.mp3"/>',
      '<title>Звук</title><link>https://example.org/4</link><enclosure url="https://example.org/4.mp3" type="audio/mpeg"/>',
    ),
  );
  const audio = Object.fromEntries(items.map((item) => [item.title, item.audioUrl]));
  expect(audio).toEqual({
    Конспект: undefined,
    Картинка: undefined,
    "Без типа": "https://example.org/3.mp3",
    Звук: "https://example.org/4.mp3",
  });
});
