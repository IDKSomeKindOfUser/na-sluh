import { expect, test } from "vitest";
import {
  canAddLink,
  canRestore,
  emptyShelf,
  fitsFile,
  importShelf,
  MAX_FILE_BYTES,
  type Shelf,
} from "@/marks/marks";

function shelfWithTitle(length: number): Shelf {
  return {
    ...emptyShelf(),
    links: [{ url: "https://example.org/a", title: "a".repeat(length) }],
  };
}

function shelfWithMarks(count: number): Shelf {
  return {
    ...emptyShelf(),
    marks: Object.fromEntries(
      Array.from({ length: count }, (_, index) => [`record-number-${index}`, "want" as const]),
    ),
  };
}

function importedLinks(current: Shelf, links: { url: string; title: string }[]): Shelf {
  const text = JSON.stringify({
    app: "na-sluh",
    version: 1,
    marks: {},
    links,
    pending: {},
  });
  const result = importShelf(current, text);
  if (!result.ok) throw new Error("Импорт не удался");
  return result.shelf;
}

test("пустую полку и полку с отметками в пределах файла можно восстановить", () => {
  expect(canRestore(emptyShelf())).toBe(true);
  const marks = shelfWithMarks(4000);
  expect(fitsFile(marks)).toBe(false);
  expect(canRestore(marks)).toBe(true);
});

test("ссылкам без запаса под новые отметки файл всё ещё помещается, а сверх предела — нет", () => {
  const ready = shelfWithTitle(MAX_FILE_BYTES - 64 * 1024);
  expect(fitsFile(ready)).toBe(false);
  expect(canRestore(ready)).toBe(true);
  expect(canRestore(shelfWithTitle(MAX_FILE_BYTES))).toBe(false);
});

test("ссылку можно добавить к полке с четырьмя тысячами отметок", () => {
  const shelf: Shelf = {
    ...shelfWithMarks(4000),
    links: [{ url: "https://example.org/a", title: "Короткая" }],
  };
  expect(canAddLink(shelf)).toBe(true);
});

test("ссылку нельзя добавить, если ссылки не оставляют запас под отметки", () => {
  expect(canAddLink(shelfWithTitle(MAX_FILE_BYTES - 64 * 1024))).toBe(false);
});

test("ссылку нельзя добавить, если полка с отметками уже больше предельного файла", () => {
  const shelf: Shelf = {
    ...shelfWithMarks(50000),
    links: [{ url: "https://example.org/a", title: "Короткая" }],
  };
  expect(canRestore(shelf)).toBe(false);
  expect(canAddLink(shelf)).toBe(false);
});

test("длинный заголовок импортированной ссылки обрезается до 200 символов", () => {
  const imported = importedLinks(emptyShelf(), [
    { url: "https://example.org/long", title: "a".repeat(300) },
  ]);
  expect(imported.links).toEqual([{ url: "https://example.org/long", title: "a".repeat(200) }]);
});

test("обычный заголовок и короткие заголовки текущей полки не меняются", () => {
  const current: Shelf = {
    ...emptyShelf(),
    links: [{ url: "https://example.org/old", title: "Короткий заголовок" }],
  };
  const imported = importedLinks(current, [
    { url: "https://example.org/normal", title: "Обычная ссылка" },
  ]);
  expect(imported.links).toEqual([
    { url: "https://example.org/old", title: "Короткий заголовок" },
    { url: "https://example.org/normal", title: "Обычная ссылка" },
  ]);
});
