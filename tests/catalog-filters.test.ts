import { expect, test } from "vitest";
import {
  type CatalogFilters,
  catalogHref,
  parseFilters,
  QUERY_LIMIT,
  searchTerms,
} from "@/catalog/filters";
import { kindEnum } from "@/db/schema";

const defaults: CatalogFilters = {
  query: "",
  topic: null,
  kind: null,
  sitting: null,
  page: 1,
};

test("пустой адрес и повторяющиеся параметры дают значения по умолчанию", () => {
  expect(parseFilters({})).toEqual(defaults);
  expect(
    parseFilters({
      q: ["книга", "рассказ"],
      topic: ["art", "science"],
      kind: ["podcast", "youtube"],
      sitting: ["hour", "short"],
      page: ["2", "3"],
    }),
  ).toEqual(defaults);
});

test("поиск сворачивает пробелы до обрезки и убирает пробел на границе", () => {
  expect(parseFilters({ q: " \tЗимний\n  \r лес  " }).query).toBe("Зимний лес");
  const prefix = "я".repeat(QUERY_LIMIT - 1);
  expect(parseFilters({ q: `  ${prefix}   хвост` }).query).toBe(prefix);
  expect(parseFilters({ q: `${prefix}аб` }).query).toBe(`${prefix}а`);
});

test("тема допускает только строчные латинские буквы, цифры и дефисы", () => {
  for (const topic of ["a", "0", "art-2", "a".repeat(50)]) {
    expect(parseFilters({ topic }).topic).toBe(topic);
  }
  for (const topic of ["", "Art", "арт", "art_2", "art/2", " art", "art ", "a".repeat(51)]) {
    expect(parseFilters({ topic }).topic).toBeNull();
  }
});

test("формат и время принимают только допустимые значения", () => {
  for (const kind of kindEnum.enumValues) {
    expect(parseFilters({ kind }).kind).toBe(kind);
  }
  for (const sitting of ["short", "hour", "parts"]) {
    expect(parseFilters({ sitting }).sitting).toBe(sitting);
  }
  expect(parseFilters({ kind: "book", sitting: "long" })).toEqual(defaults);
  expect(parseFilters({ kind: "Podcast", sitting: " hour" })).toEqual(defaults);
});

test("номер страницы состоит из одной–четырёх цифр без ведущего нуля", () => {
  for (const page of ["1", "2", "1000", "9999"]) {
    expect(parseFilters({ page }).page).toBe(Number(page));
  }
  for (const page of ["", "0", "02", "-2", "+2", "2.0", "2e1", " 2", "2 ", "2x", "10000"]) {
    expect(parseFilters({ page }).page).toBe(1);
  }
});

test("адрес пропускает значения по умолчанию и сохраняет порядок параметров", () => {
  expect(catalogHref(defaults)).toBe("/catalog");
  expect(catalogHref({ ...defaults, page: 2 })).toBe("/catalog?page=2");
  expect(catalogHref({ ...defaults, topic: "art", sitting: "parts" })).toBe(
    "/catalog?topic=art&sitting=parts",
  );
  expect(
    catalogHref({ query: "test", topic: "art", kind: "audio_drama", sitting: "hour", page: 3 }),
  ).toBe("/catalog?q=test&topic=art&kind=audio_drama&sitting=hour&page=3");
});

test("кириллица и специальные символы сохраняются при чтении адреса", () => {
  const filters: CatalogFilters = {
    query: "Ёлка & снег #1 + 50%",
    topic: "art",
    kind: "podcast",
    sitting: "short",
    page: 2,
  };
  const url = new URL(catalogHref(filters), "https://example.test");
  expect(url.pathname).toBe("/catalog");
  expect(url.hash).toBe("");
  expect(parseFilters(Object.fromEntries(url.searchParams))).toEqual(filters);
});

test("поиск разделяет слова по пробелам и знакам препинания, меняет регистр и ё", () => {
  expect(searchTerms('  «ЁЛКА»"Tree":ЛЁД,снег!Ночь?День.(СОН)\t ')).toEqual([
    "елка",
    "tree",
    "лед",
    "снег",
    "ночь",
    "день",
    "сон",
  ]);
  expect(searchTerms('«»":,!? .()')).toEqual([]);
  expect(searchTerms("  \n ")).toEqual([]);
  expect(searchTerms("100% a_b c\\d")).toEqual(["100%", "a_b", "c\\d"]);
});

test("в поиске остаются первые восемь непустых слов", () => {
  expect(searchTerms("... 1 2 3 4 5 6 7 8 9 10")).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
});
