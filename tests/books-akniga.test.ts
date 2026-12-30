import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseBookPage, parseSitemap, parseSitemapIndex } from "@/books/akniga";

const site = "https://akniga.org";
const pageUrl = `${site}/kniga`;

function fixture(name: string) {
  return readFileSync(`tests/fixtures/akniga/${name}`, "utf8");
}

function sitemapIndex(...urls: string[]) {
  return `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    ${urls.map((url) => `<sitemap><loc>${url}</loc></sitemap>`).join("")}
  </sitemapindex>`;
}

test("из индекса берутся только карты аудиокниг", () => {
  expect(parseSitemapIndex(fixture("sitemap-index.xml"))).toEqual([
    `${site}/sitemap_audiobooks_1.xml`,
    `${site}/sitemap_audiobooks_2.xml`,
    `${site}/sitemap_audiobooks_10.xml`,
    `${site}/sitemap_audiobooks_154.xml`,
    `${site}/sitemap_audiobooks_155.xml`,
  ]);
});

test("номера карт сортируются как числа независимо от порядка в файле", () => {
  const xml = sitemapIndex(
    `${site}/sitemap_audiobooks_10.xml`,
    "https://akniga.org.example.org/sitemap_audiobooks_1.xml",
    "http://akniga.org/sitemap_audiobooks_3.xml",
    `${site}/sitemap_audiobooks_7.xml?x=1`,
    `${site}/sitemap_audiobooks_extra.xml`,
    `${site}/sitemap_audiobooks_2.xml`,
    `${site}/sitemap_audiobooks_1.xml`,
  );
  expect(parseSitemapIndex(xml)).toEqual([
    `${site}/sitemap_audiobooks_1.xml`,
    `${site}/sitemap_audiobooks_2.xml`,
    `${site}/sitemap_audiobooks_10.xml`,
  ]);
});

test.each([
  "<html><body>Ошибка</body></html>",
  "<urlset/>",
  sitemapIndex(),
  sitemapIndex(`${site}/sitemap_authors_1.xml`, `${site}/sitemap_general_1.xml`),
  sitemapIndex("https://example.org/sitemap_audiobooks_1.xml"),
])("ошибка чтения индекса «%s»", (xml) => {
  expect(() => parseSitemapIndex(xml)).toThrow();
});

test("страницы идут в порядке файла, даты учитывают часовой пояс", () => {
  expect(parseSitemap(fixture("sitemap-books.xml"))).toEqual([
    {
      url: `${site}/komacu-sake-den-kogda-lyubuyutsya-lunoy`,
      lastmod: new Date("2026-12-29T11:56:50Z"),
    },
    { url: `${site}/vladmeli-vladimir-vtoroy-shans`, lastmod: new Date("2026-12-29T13:21:00Z") },
    { url: `${site}/reznik-mayk-po-doroge-pamyati-1`, lastmod: new Date("2026-12-29T13:30:00Z") },
    {
      url: `${site}/rakitin-aleksey-sibirskaya-yazva-v-sverdlovske-1979-god`,
      lastmod: new Date("2026-12-29T07:40:00Z"),
    },
    { url: `${site}/romel-pervoden`, lastmod: new Date("2026-12-29T12:00:25Z") },
  ]);
});

test("в карте остаются только адреса книг, пропущенная и неверная даты дают null", () => {
  const xml = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url><loc>${site}/b</loc></url>
    <url><loc>https://example.org/kniga</loc></url>
    <url><loc>http://akniga.org/kniga</loc></url>
    <url><loc>${site}/</loc></url>
    <url><loc>${site}/author/ivanov</loc></url>
    <url><loc>${site}/kniga?x=1</loc></url>
    <url><loc>${site}/kniga#audio</loc></url>
    <url><loc>${site}/a</loc><lastmod>неизвестно</lastmod></url>
  </urlset>`;
  expect(parseSitemap(xml)).toEqual([
    { url: `${site}/b`, lastmod: null },
    { url: `${site}/a`, lastmod: null },
  ]);
});

test.each(["", "<html>Ошибка</html>", "<sitemapindex/>"])("ошибка чтения карты «%s»", (xml) => {
  expect(() => parseSitemap(xml)).toThrow();
});

test("книга во втором скрипте, один чтец и длительность больше суток", () => {
  expect(parseBookPage(fixture("long.html"), pageUrl)).toEqual({
    url: pageUrl,
    title: "Гарри Поттер и методы рационального мышления",
    authors: ["Юдковский Элиезер"],
    narrators: ["Васильев Сергей"],
    genre: "Фантастика, фэнтези",
    durationMinutes: 4474,
    free: true,
  });
});

test("два чтеца в порядке страницы", () => {
  expect(parseBookPage(fixture("two-narrators.html"), pageUrl)).toMatchObject({
    title: "Звонарь",
    narrators: ["Кириллова Василиса", "Солярис"],
    durationMinutes: 13,
  });
});

test("без чтеца и с пробелом в конце названия", () => {
  expect(parseBookPage(fixture("no-narrator.html"), pageUrl)).toMatchObject({
    title: "Охота на электроовец: большая книга искусственного интеллекта. Том 1",
    narrators: [],
  });
});

test("платная запись", () => {
  expect(parseBookPage(fixture("paid.html"), pageUrl)).toMatchObject({
    authors: ["Цвейг Стефан"],
    durationMinutes: 543,
    free: false,
  });
});

function jsonLd(json: string) {
  return `<script type="application/ld+json">${json}</script>`;
}

function book(fields: Record<string, unknown>) {
  return jsonLd(JSON.stringify({ "@context": "https://schema.org", "@type": "Book", ...fields }));
}

test("после битого скрипта читаются оба автора, пробелы сокращаются, сущности остаются текстом", () => {
  const html =
    jsonLd("{") +
    book({
      name: "  А  &amp;\n Б &lt;текст&gt;  ",
      author: [{ name: "  Иванов\t Иван " }, { name: " Петров  Пётр " }],
      workExample: { "@type": "Audiobook", readBy: { name: "  Сидоров\n  Павел " } },
    });
  expect(parseBookPage(html, pageUrl)).toEqual({
    url: pageUrl,
    title: "А &amp; Б &lt;текст&gt;",
    authors: ["Иванов Иван", "Петров Пётр"],
    narrators: ["Сидоров Павел"],
    genre: null,
    durationMinutes: null,
    free: true,
  });
});

test.each([
  ["PT13M", 13],
  ["PT9H", 540],
  ["PT0M", null],
  ["PT0H0M", null],
  ["PT9Hсломано", null],
  ["неизвестно", null],
] as const)("длительность «%s» в минутах", (duration, minutes) => {
  const html = book({
    name: "Книга",
    author: { name: "Автор" },
    workExample: { "@type": "Audiobook", duration },
  });
  expect(parseBookPage(html, pageUrl).durationMinutes).toBe(minutes);
});

test.each([
  ["нет книги", jsonLd('{"@type":"WebSite","name":"Сайт"}')],
  ["битый JSON", jsonLd('{"@type":"Book",')],
  ["нет названия", book({ author: { name: "Автор" } })],
  ["пустое название", book({ name: "  ", author: { name: "Автор" } })],
  ["нет автора", book({ name: "Книга" })],
  ["пустой список авторов", book({ name: "Книга", author: [] })],
  ["пустое имя автора", book({ name: "Книга", author: { name: "  " } })],
])("ошибка чтения страницы, если %s", (_, html) => {
  expect(() => parseBookPage(html, pageUrl)).toThrow();
});
