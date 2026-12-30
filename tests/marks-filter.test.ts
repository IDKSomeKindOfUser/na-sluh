import { expect, test } from "vitest";
import type { HomeEntry } from "@/home/types";
import { filterSaved, type SavedFilters } from "@/marks/filter";

const defaults: SavedFilters = { query: "", topic: "", kind: "", sitting: "" };
const tree: HomeEntry = {
  id: 3,
  slug: "tree",
  title: "Зимняя Ёлка",
  author: "Пётр Смирнов",
  topic: "Сказки",
  kind: "audiobook",
  sitting: "parts",
  note: "Снег",
  activities: [],
  addedOn: null,
  cover: null,
  color: null,
  link: {
    url: "https://books.example/tree",
    source: "Книги",
    paid: false,
    isSearch: false,
    durationMinutes: null,
  },
};
const entries: HomeEntry[] = [
  tree,
  { ...tree, id: 1, slug: "radio", kind: "podcast" },
  { ...tree, id: 4, slug: "plain", title: "Елка", author: "Анна", topic: "Природа" },
  { ...tree, id: 2, slug: "short", sitting: "short" },
  { ...tree, id: 5, slug: "untimed", sitting: null },
];

function slugs(filters: Partial<SavedFilters>) {
  return filterSaved(entries, { ...defaults, ...filters }).map((entry) => entry.slug);
}

test("пустые фильтры сохраняют порядок и записи без времени", () => {
  const original = structuredClone(entries);
  expect(filterSaved(entries, defaults)).toEqual(original);
  expect(entries).toEqual(original);
  expect(filterSaved([], defaults)).toEqual([]);
});

test("тема сравнивается по названию, формат и время по значениям записи", () => {
  expect(slugs({ topic: "Сказки" })).toEqual(["tree", "radio", "short", "untimed"]);
  expect(slugs({ kind: "audiobook" })).toEqual(["tree", "plain", "short", "untimed"]);
  expect(slugs({ sitting: "parts" })).toEqual(["tree", "radio", "plain"]);
  expect(slugs({ topic: "stories" })).toEqual([]);
});

test("поиск, тема, формат и время должны совпасть одновременно", () => {
  const filters = { topic: "Сказки", kind: "audiobook", sitting: "parts", query: "елка" };
  expect(slugs(filters)).toEqual(["tree"]);
  expect(slugs({ ...filters, query: "Анна" })).toEqual([]);
});

test("каждое слово ищется по части названия или автора с учётом е и ё в обе стороны", () => {
  expect(slugs({ query: "мИР «ИМН» елка ПЕТР" })).toEqual(["tree", "radio", "short", "untimed"]);
  expect(slugs({ query: "ЁЛКА анн" })).toEqual(["plain"]);
  expect(slugs({ query: "елка петр отсутствует" })).toEqual([]);
  expect(slugs({ query: "Снег" })).toEqual([]);
  expect(slugs({ query: "Сказки" })).toEqual([]);
});

test("поиск пропускает пунктуацию и ограничивается первыми восемью словами", () => {
  expect(slugs({ query: "«!»,. (?)" })).toEqual(entries.map((entry) => entry.slug));
  expect(slugs({ query: "з и м н я ел ка петр лишнее" })).toEqual([
    "tree",
    "radio",
    "short",
    "untimed",
  ]);
});

test("процент, подчёркивание и обратная косая черта ищутся буквально", () => {
  const symbols = { ...tree, title: "100% a_b c\\d" };
  const similar = { ...tree, id: 6, slug: "similar", title: "1000 axb cd" };
  for (const query of ["100%", "a_b", "c\\d"]) {
    expect(filterSaved([similar, symbols], { ...defaults, query })).toEqual([symbols]);
  }
});
