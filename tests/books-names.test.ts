import { beforeAll, describe, expect, test } from "vitest";
import { collectBooks, SITEMAP_INDEX_URL } from "@/books/collect";
import { closeDatabase, openDatabase } from "@/db/client";
import { entries, links, sources, topics } from "@/db/schema";

describe("Порядок слов в именах авторов", () => {
  let displayAuthors: (authors: string[]) => string[];

  beforeAll(async () => {
    // Load only for unit tests so the collector tests can run before the module exists.
    const modulePath = "@/books/names";
    ({ displayAuthors } = await import(modulePath));
  });

  test.each([
    ["Цвейг Стефан", "Стефан Цвейг"],
    ["Григорович Дмитрий", "Дмитрий Григорович"],
    ["Юдковский Элиезер", "Элиезер Юдковский"],
    ["Толстой Лев Николаевич", "Лев Николаевич Толстой"],
    ["Лавкрафт Говард Филлипс", "Говард Филлипс Лавкрафт"],
    ["Толстой Л. Н.", "Л. Н. Толстой"],
    ["  Цвейг   Стефан  ", "Стефан Цвейг"],
    ["Ле Гуин Урсула", "Урсула Ле Гуин"],
    ["ван Вогт Альфред", "Альфред ван Вогт"],
    ["де Сент-Экзюпери Антуан", "Антуан де Сент-Экзюпери"],
    ["Деникен Эрих фон", "Эрих фон Деникен"],
    ["де Сент-Экзюпери Антуан Мари", "Антуан Мари де Сент-Экзюпери"],
  ])("%s → %s", (input, expected) => {
    expect(displayAuthors([input])).toEqual([expected]);
  });

  test.each([
    "ФОН",
    "Ван",
    "де",
    "Ле",
    "ла",
    "Да",
    "ди",
    "Дю",
    "дель",
    "Дер",
  ])("Частица %s остаётся с фамилией", (particle) => {
    expect(displayAuthors([`${particle} Вогт Альфред`])).toEqual([`Альфред ${particle} Вогт`]);
    expect(displayAuthors([`Альфред ${particle} Вогт`])).toEqual([`Альфред ${particle} Вогт`]);
  });

  test.each([
    "Лев Николаевич Толстой",
    "Анна Андреевна Ахматова",
    "Мария Ильинична Ульянова",
    "Анна Кузьмишна Петрова",
    "Эрих фон Деникен",
    "Ромель",
    "Дж. Р. Р. Толкин",
    "А. Беляев",
    "Габриэль Гарсиа Маркес Лопес",
    "Иванов и Петров",
    "Иванов & Петров",
    "Автор2 Пётр",
    "Братья Гримм",
    "Сестры Бронте",
    "Сёстры Бронте",
    "",
  ])("Сохраняет порядок слов в «%s»", (name) => {
    expect(displayAuthors([name])).toEqual([name]);
  });

  test.each([
    ["А.С. Пушкин", "А.С. Пушкин"],
    ["Дж.Р.Р. Толкин", "Дж.Р.Р. Толкин"],
    ["Пушкин А.С.", "А.С. Пушкин"],
    ["Конан Дойл Артур", "Артур Конан Дойл"],
    ["Артур Конан Дойл", "Артур Конан Дойл"],
    ["Гарсиа Маркес Габриэль", "Габриэль Гарсиа Маркес"],
    ["Габриэль Гарсиа Маркес", "Габриэль Гарсиа Маркес"],
    ["Варгас Льоса Марио", "Марио Варгас Льоса"],
  ])("Слитные инициалы и двойные фамилии: %s → %s", (input, expected) => {
    expect(displayAuthors([input])).toEqual([expected]);
  });

  test("Убирает только внешние пробелы у имени с отчеством на втором месте", () => {
    expect(displayAuthors(["  Лев  Николаевич Толстой  "])).toEqual(["Лев  Николаевич Толстой"]);
  });

  test("Сохраняет обе части общей фамилии при любом положении одиночного слова", () => {
    for (const authors of [
      ["Стругацкий", "Аркадий Борис"],
      ["Аркадий", "Стругацкий Борис"],
      ["Стругацкий Аркадий", "Борис"],
    ]) {
      expect(displayAuthors(authors)).toEqual(authors);
    }
  });

  test("Обрабатывает полные имена по порядку, сохраняя повторы и исходный массив", () => {
    const authors = ["Иванов Иван", "Петров Пётр", "Иванов Иван"];
    expect(displayAuthors(authors)).toEqual(["Иван Иванов", "Пётр Петров", "Иван Иванов"]);
    expect(authors).toEqual(["Иванов Иван", "Петров Пётр", "Иванов Иван"]);
    expect(displayAuthors([])).toEqual([]);
  });
});

const now = new Date("2026-02-01T12:00:00Z");
const site = "https://akniga.org";
const mapUrl = `${site}/sitemap_audiobooks_1.xml`;
const xml = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

function page(url: string, author: string) {
  const book = {
    "@type": "Book",
    name: "Письмо",
    url,
    author: [{ "@type": "Person", name: author }],
    genre: "Классика",
    isAccessibleForFree: true,
    workExample: {
      "@type": "Audiobook",
      name: "Письмо",
      url,
      readBy: [{ "@type": "Person", name: "Петров Пётр" }],
      duration: "PT1H30M",
    },
  };
  return `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": [book] })}</script>`;
}

test("Сбор сохраняет имя перед фамилией, связывает вторую запись и сохраняет порядок фамилии в адресе", async () => {
  const db = await openDatabase();
  try {
    await db.insert(topics).values({ id: "classic", name: "Классика", position: 0 });
    await db.insert(sources).values({ id: "akniga", name: "Акнига", host: "akniga.org" });
    const first = `${site}/first`;
    const second = `${site}/second`;
    const other = `${site}/other`;
    const responses = new Map([
      [
        SITEMAP_INDEX_URL,
        `<sitemapindex ${xml}><sitemap><loc>${mapUrl}</loc></sitemap></sitemapindex>`,
      ],
      [first, page(first, "Цвейг Стефан")],
      [second, page(second, "Цвейг Стефан")],
      [other, page(other, "Толстой Лев Николаевич")],
    ]);
    async function fetchPage(url: string) {
      const body = responses.get(url);
      if (body === undefined) throw new Error(`Неизвестный адрес ${url}`);
      return body;
    }
    async function collect(url: string) {
      const item = `<url><loc>${url}</loc><lastmod>${now.toISOString()}</lastmod></url>`;
      responses.set(mapUrl, `<urlset ${xml}>${item}</urlset>`);
      return collectBooks(db, fetchPage, { now, maxPages: 50, pause: async () => {} });
    }

    expect(await collect(first)).toMatchObject({ added: 1, errors: [] });
    expect(await collect(second)).toMatchObject({ linked: 1, added: 0, errors: [] });
    expect(await collect(other)).toMatchObject({ review: 1, errors: [] });
    const books = await db.select().from(entries).orderBy(entries.id);
    expect(books).toMatchObject([
      { title: "Письмо", author: "Стефан Цвейг" },
      { title: "Письмо", author: "Лев Николаевич Толстой", slug: "pismo-tolstoy-lev-nikolaevich" },
    ]);
    expect(await db.select().from(links).orderBy(links.id)).toMatchObject([
      { entryId: books[0]?.id, url: first, position: 0 },
      { entryId: books[0]?.id, url: second, position: 1 },
      { entryId: books[1]?.id, url: other, position: 0 },
    ]);
  } finally {
    await closeDatabase(db);
  }
}, 30000);
