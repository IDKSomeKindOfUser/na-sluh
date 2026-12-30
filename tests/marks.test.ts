import { expect, test } from "vitest";
import {
  addLink,
  emptyShelf,
  exportShelf,
  importShelf,
  migrateLegacy,
  parseShelf,
  removeLink,
  type Shelf,
  setMark,
} from "@/marks/marks";

const first = { url: "https://example.org/a", title: "Первая" };
const second = { url: "https://example.org/b", title: "Вторая" };
const third = { url: "https://example.org/c", title: "Третья" };
const header = { app: "na-sluh", version: 1 };
const unsafeKeys = JSON.parse('{"__proto__":"want","constructor":"on","toString":"done"}');

function frozen(shelf: Shelf): Shelf {
  Object.freeze(shelf.marks);
  Object.freeze(shelf.pending);
  for (const link of shelf.links) Object.freeze(link);
  Object.freeze(shelf.links);
  return Object.freeze(shelf);
}

test("emptyShelf создаёт независимые пустые полки", () => {
  const shelf = emptyShelf();
  shelf.marks.dune = "want";
  shelf.links.push(first);
  shelf.pending.Звезда = "on";
  expect(emptyShelf()).toEqual({ marks: {}, links: [], pending: {} });
});

test.each([
  null,
  "{",
  "null",
  "[]",
  "42",
  '"строка"',
])("parseShelf возвращает пустую полку для %s", (raw) => {
  expect(parseShelf(raw)).toEqual(emptyShelf());
});

test("parseShelf отбрасывает только ошибочные элементы и сохраняет первую ссылку", () => {
  const raw = JSON.stringify({
    marks: { a: "want", b: "on", c: "done", d: "no", bad: "later", x: null },
    pending: { Звезда: "on", Ошибка: 1 },
    links: [
      null,
      { title: "Без адреса" },
      { url: "javascript:alert(1)", title: "Ошибка" },
      first,
      { ...first, title: "Повтор" },
      { url: "abc", title: "Ошибка" },
      second,
    ],
  });
  expect(parseShelf(raw)).toEqual({
    marks: { a: "want", b: "on", c: "done", d: "no" },
    pending: { Звезда: "on" },
    links: [first, second],
  });
});

test("parseShelf проверяет тип каждого раздела отдельно", () => {
  const shelf = { marks: { a: "want" }, pending: { Звезда: "on" }, links: [first] };
  for (const marks of [null, ["want"], "done"]) {
    expect(parseShelf(JSON.stringify({ ...shelf, marks }))).toEqual({
      ...shelf,
      marks: {},
    });
  }
  expect(parseShelf(JSON.stringify({ ...shelf, pending: ["on"], links: {} }))).toEqual({
    ...shelf,
    pending: {},
    links: [],
  });
});

test("внешние ключи прототипа не становятся отметками", () => {
  const data = {
    marks: { ...unsafeKeys, dune: "want" },
    pending: { ...unsafeKeys, Звезда: "on" },
    links: [],
  };
  const expected = { marks: { dune: "want" }, pending: { Звезда: "on" }, links: [] };
  const parsed = parseShelf(JSON.stringify(data));
  expect(parsed).toEqual(expected);
  expect(importShelf(emptyShelf(), JSON.stringify({ ...header, ...data }))).toEqual({
    ok: true,
    shelf: expected,
  });
  const legacy = JSON.stringify({ ...unsafeKeys, Дюна: "want", Звезда: "on" });
  const migrated = migrateLegacy(emptyShelf(), legacy, { Дюна: "dune" });
  expect(migrated).toEqual(expected);
  for (const shelf of [parsed, migrated]) {
    expect(Object.keys(shelf.marks)).toEqual(["dune"]);
    expect(Object.keys(shelf.pending)).toEqual(["Звезда"]);
  }
});

test("migrateLegacy сохраняет текущие отметки и переносит найденные названия", () => {
  const shelf = frozen({
    marks: { dune: "done", metro: "no" },
    pending: { Метро: "want", Звезда: "on", Луна: "no" },
    links: [first],
  });
  const old = JSON.stringify({ Дюна: "want", Остров: "on", Море: "done", Ошибка: "bad" });
  const slugs = Object.freeze({ Дюна: "dune", Метро: "metro", Звезда: "star", Остров: "island" });
  const result = migrateLegacy(shelf, old, slugs);
  expect(result).toEqual({
    marks: { dune: "done", metro: "no", star: "on", island: "on" },
    pending: { Луна: "no", Море: "done" },
    links: [first],
  });
  expect(migrateLegacy(frozen(result), old, slugs)).toEqual(result);
});

test.each([
  null,
  "{",
  "null",
  '["want"]',
])("migrateLegacy обрабатывает pending даже при старых данных %s", (raw) => {
  const shelf = frozen({
    marks: { dune: "done" },
    pending: { Дюна: "want", Звезда: "on", Луна: "no" },
    links: [],
  });
  expect(migrateLegacy(shelf, raw, { Дюна: "dune", Звезда: "star" })).toEqual({
    marks: { dune: "done", star: "on" },
    pending: { Луна: "no" },
    links: [],
  });
});

test("setMark добавляет, меняет и удаляет отметку по slug", () => {
  const shelf = frozen({ marks: { metro: "no" }, pending: { Дюна: "on" }, links: [first] });
  const added = setMark(shelf, "dune", "want");
  expect(added).toEqual({ ...shelf, marks: { metro: "no", dune: "want" } });
  const changed = setMark(frozen(added), "dune", "done");
  expect(changed).toEqual({ ...shelf, marks: { metro: "no", dune: "done" } });
  expect(setMark(frozen(changed), "dune", null)).toEqual(shelf);
  expect(setMark(shelf, "missing", null)).toEqual(shelf);
});

test.each([
  "",
  "abc",
  "https://",
  "ftp://example.org",
  "javascript:alert(1)",
  "data:text/plain,x",
])("addLink отклоняет адрес %s", (url) => {
  expect(addLink(frozen(emptyShelf()), { url, title: "Ссылка" })).toEqual({
    ok: false,
    reason: "url",
  });
});

test("addLink обрезает пробелы и длинное название, добавляет ссылку в конец", () => {
  const shelf = frozen({ marks: { dune: "on" }, pending: { Луна: "no" }, links: [first] });
  const title = "а".repeat(200);
  const link = Object.freeze({ url: "  http://example.org/b  ", title: `  ${title}б  ` });
  expect(addLink(shelf, link)).toEqual({
    ok: true,
    shelf: { ...shelf, links: [first, { url: "http://example.org/b", title }] },
  });
});

test("addLink подставляет имя хоста и проверяет повторы после обрезки пробелов", () => {
  const shelf = frozen({ ...emptyShelf(), links: [first] });
  const url = "https://www.example.org:8080/a?b=1";
  expect(addLink(shelf, { url, title: "  " })).toEqual({
    ok: true,
    shelf: { ...shelf, links: [first, { url, title: "www.example.org" }] },
  });
  expect(addLink(shelf, { url: ` ${first.url} `, title: "Другое" })).toEqual({
    ok: false,
    reason: "duplicate",
  });
});

test("removeLink удаляет только точное совпадение и сохраняет порядок", () => {
  const shelf = frozen({
    marks: { dune: "on" },
    pending: { Луна: "no" },
    links: [first, second, third],
  });
  expect(removeLink(shelf, second.url)).toEqual({ ...shelf, links: [first, third] });
  expect(removeLink(shelf, ` ${second.url} `)).toEqual(shelf);
  expect(removeLink(shelf, "https://example.org/unknown")).toEqual(shelf);
});

test("exportShelf записывает версию и все разделы, importShelf восстанавливает полку", () => {
  const shelf = frozen({
    marks: { dune: "done" },
    pending: { Луна: "no" },
    links: [first, second],
  });
  const text = exportShelf(shelf);
  expect(JSON.parse(text)).toEqual({ ...header, ...shelf });
  expect(importShelf(frozen(emptyShelf()), text)).toEqual({ ok: true, shelf });
});

test("importShelf отклоняет повреждённый файл, чужой формат и неверные типы разделов", () => {
  const current = frozen({ marks: { dune: "on" }, pending: { Луна: "no" }, links: [first] });
  const valid = { ...header, marks: { dune: "done" }, pending: {}, links: [] };
  const invalid = [
    null,
    [],
    "строка",
    { ...valid, app: "other" },
    { ...valid, version: "1" },
    { ...valid, version: 2 },
    { ...valid, marks: [] },
    { ...valid, marks: null },
    { ...valid, links: {} },
    { ...valid, pending: [] },
    { ...valid, pending: null },
    { ...valid, links: undefined },
  ];
  expect(importShelf(current, "{")).toEqual({ ok: false });
  for (const value of invalid) {
    expect(importShelf(current, JSON.stringify(value))).toEqual({ ok: false });
  }
});

test("importShelf объединяет полки, сохраняя порядок и выбирая первое название из файла", () => {
  const current = frozen({
    marks: { dune: "want", metro: "on" },
    pending: { Луна: "no", Звезда: "want" },
    links: [first, second],
  });
  const renamed = { ...first, title: "Новое название" };
  const fourth = { url: "https://example.org/d", title: "Четвёртая" };
  const text = JSON.stringify({
    ...header,
    marks: { dune: "done", metro: "bad", island: "no" },
    pending: { Луна: "on", Звезда: null, Море: "done" },
    links: [
      third,
      renamed,
      { ...first, title: "Повтор" },
      { url: "abc", title: "Ошибка" },
      fourth,
      third,
    ],
  });
  expect(importShelf(current, text)).toEqual({
    ok: true,
    shelf: {
      marks: { dune: "done", metro: "on", island: "no" },
      pending: { Луна: "on", Звезда: "want", Море: "done" },
      links: [renamed, second, third, fourth],
    },
  });
});
