import { expect, test } from "vitest";
import { emptyShelf, fitsFile, MAX_FILE_BYTES, type Shelf } from "@/marks/marks";

function shelfWithTitle(length: number): Shelf {
  return {
    ...emptyShelf(),
    links: [{ url: "https://example.org/a", title: "a".repeat(length) }],
  };
}

test("полка с обычными ссылками помещается в файл", () => {
  expect(fitsFile(shelfWithTitle(100))).toBe(true);
});

test("ссылки не занимают запас, оставленный под новые отметки", () => {
  expect(fitsFile(shelfWithTitle(MAX_FILE_BYTES - 64 * 1024))).toBe(false);
});

test("размер считается в байтах, а не в символах", () => {
  const shelf: Shelf = {
    ...emptyShelf(),
    links: [{ url: "https://example.org/a", title: "я".repeat(500 * 1024) }],
  };
  expect(fitsFile(shelf)).toBe(false);
});

test("файл с отметками поверх полной полки всё ещё загружается обратно", () => {
  const shelf: Shelf = {
    ...shelfWithTitle(MAX_FILE_BYTES - 128 * 1024 - 1024),
    marks: Object.fromEntries(
      Array.from({ length: 200 }, (_, index) => [`record-number-${index}`, "want" as const]),
    ),
  };
  expect(fitsFile(shelf)).toBe(true);
});

test("файл, забитый отметками, не принимается: новые отметки не должны упереться в предел", () => {
  const shelf: Shelf = {
    ...emptyShelf(),
    marks: Object.fromEntries(
      Array.from({ length: 4000 }, (_, index) => [`record-number-${index}`, "want" as const]),
    ),
  };
  expect(fitsFile(shelf)).toBe(false);
});
