import { expect, test } from "vitest";
import { isFilteredCatalog } from "@/catalog/canonical";
import { parseFilters } from "@/catalog/filters";
import { kindEnum } from "@/db/schema";

test("пустые и неразобранные параметры не считаются фильтром", () => {
  expect(isFilteredCatalog(parseFilters({ q: "", page: "2" }))).toBe(false);
  expect(isFilteredCatalog(parseFilters({ page: "3" }))).toBe(false);
  expect(isFilteredCatalog(parseFilters({ topic: "НЕ-ТОПИК" }))).toBe(false);
  expect(isFilteredCatalog(parseFilters({ q: "   " }))).toBe(false);
});

test("поиск, тема, формат и время считаются фильтром", () => {
  expect(isFilteredCatalog(parseFilters({ q: "дюна" }))).toBe(true);
  expect(isFilteredCatalog(parseFilters({ topic: "art" }))).toBe(true);
  for (const kind of kindEnum.enumValues) {
    expect(isFilteredCatalog(parseFilters({ kind }))).toBe(true);
  }
  expect(isFilteredCatalog(parseFilters({ sitting: "hour" }))).toBe(true);
});
