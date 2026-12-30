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
