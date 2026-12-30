import { expect, test } from "vitest";
import { slugMayMatch, workKey } from "@/books/match";

test("регистр, ё, кавычки, знаки препинания и пробелы не меняют ключ", () => {
  expect(workKey("  «Ёж» —  в тумане! ", [" СЕМЁНов   Пётр "])).toBe(
    workKey('"еж" в тумане', ["Семенов Петр"]),
  );
});

test("порядок слов в имени автора не меняет ключ", () => {
  expect(workKey("Книга", ["Юдковский Элиезер"])).toBe(workKey("Книга", ["Элиезер Юдковский"]));
});

test("порядок соавторов не меняет ключ", () => {
  expect(workKey("Книга", ["Иванов Иван", "Петров Пётр"])).toBe(
    workKey("Книга", ["Петров Пётр", "Иванов Иван"]),
  );
});

test("другой автор меняет ключ", () => {
  expect(workKey("Звонарь", ["Меретина Катерина"])).not.toBe(workKey("Звонарь", ["Иванов Иван"]));
});

test.each([
  ["Звонарь", "Колокол"],
  ["Звонарь", "Звонарь: история колокольни"],
  ["Том 1", "Том 2"],
  ["День и ночь", "Ночь и день"],
])("разные ключи для «%s» и «%s»", (first, second) => {
  const authors = ["Меретина Катерина"];
  expect(workKey(first, authors)).not.toBe(workKey(second, authors));
});

test.each([
  ["meretina-katerina-zvonar", "Звонарь", "Меретина Катерина"],
  ["meretina-katerina-zvonar", "Звонарь", "Катерина Меретина"],
  ["meretina-katerina-zvonar-2", "Звонарь", "Катерина Меретина"],
  [
    "yudkovskiy-eliezer-garri-potter-i-metody-racionalnogo-myshleniya",
    "Гарри Поттер и методы рационального мышления",
    "Элиезер Юдковский",
  ],
  ["ivanov-ivan-yunyy-schegol", "Юный щегол", "Иванов Иван"],
  ["ivanov-ivan-schaste", "Счастье", "Иванов Иван"],
  ["ivanov-ivan-ezh-i-chay", "Ёж и чай", "Иванов Иван"],
  ["ivanov-ivan-podezd", "Подъезд", "Иванов Иван"],
  ["ivanov-ivan-hleb-i-syr", "Хлеб и сыр", "Иванов Иван"],
  ["ivanov-ivan-mars-2042", "Mars 2042", "Иванов Иван"],
])("адрес %s подходит для «%s», %s", (slug, title, author) => {
  expect(slugMayMatch(`https://akniga.org/${slug}`, title, [author])).toBe(true);
});

test.each([
  "meretina-katerina-kolokol",
  "ivanov-ivan-zvonar",
  "meretina-katerina-zvonar-s-kolokolni",
])("адрес %s не подходит для «Звонаря» Меретиной", (slug) => {
  expect(slugMayMatch(`https://akniga.org/${slug}`, "Звонарь", ["Катерина Меретина"])).toBe(false);
});
