import { expect, test, vi } from "vitest";
import {
  emptyShelf,
  exportShelf,
  importShelf,
  parseShelf,
  type Shelf,
  setMark,
} from "@/marks/marks";
import { createShelfStore, LEGACY_KEY, MIGRATED_KEY, SHELF_KEY } from "@/marks/store";

function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const getItem = vi.fn((key: string) => data.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => {
    data.set(key, value);
  });
  return { data, getItem, setItem };
}

test("после ошибки записи update объединяет отметки и ожидающие названия с другой вкладкой", () => {
  const initial: Shelf = {
    marks: { dune: "want", metro: "on" },
    links: [],
    pending: { Звезда: "on", Луна: "no" },
  };
  const disk = storage({ [SHELF_KEY]: exportShelf(initial) });
  const store = createShelfStore(disk);
  disk.setItem.mockImplementationOnce(() => {
    throw new Error("Нет места");
  });

  store.update((shelf) => ({
    marks: { dune: "done" },
    links: shelf.links,
    pending: { Звезда: "no", Луна: "no" },
  }));
  expect(store.getState().saved).toBe(false);

  const other: Shelf = {
    marks: { dune: "no", metro: "done", star: "want" },
    links: [],
    pending: { Звезда: "want", Луна: "on", Море: "done" },
  };
  disk.data.set(SHELF_KEY, exportShelf(other));

  store.update((shelf) => setMark(shelf, "moon", "no"));
  const expected: Shelf = {
    marks: { dune: "done", star: "want", moon: "no" },
    links: [],
    pending: { Звезда: "no", Луна: "on", Море: "done" },
  };
  expect(store.getState()).toEqual({ shelf: expected, saved: true });
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(expected));
});

test("после ошибки записи update объединяет ссылки по адресу, учитывая добавление и удаление", () => {
  const a = { url: "https://example.org/a", title: "Первая" };
  const b = { url: "https://example.org/b", title: "Вторая" };
  const c = { url: "https://example.org/c", title: "Третья" };
  const d = { url: "https://example.org/d", title: "Четвёртая" };
  const e = { url: "https://example.org/e", title: "Пятая" };
  const initial: Shelf = { marks: {}, links: [a, b, e], pending: {} };
  const disk = storage({ [SHELF_KEY]: exportShelf(initial) });
  const store = createShelfStore(disk);
  disk.setItem.mockImplementationOnce(() => {
    throw new Error("Нет места");
  });

  store.update((shelf) => ({
    marks: shelf.marks,
    links: [
      { ...a, title: "Первая локально" },
      { ...c, title: "Третья локально" },
    ],
    pending: shelf.pending,
  }));
  expect(store.getState().saved).toBe(false);

  const other: Shelf = {
    marks: {},
    links: [
      { ...a, title: "Первая из другой вкладки" },
      { ...b, title: "Вторая из другой вкладки" },
      { ...d, title: "Четвёртая из другой вкладки" },
    ],
    pending: {},
  };
  disk.data.set(SHELF_KEY, exportShelf(other));

  store.update((shelf) => setMark(shelf, "dune", "want"));
  const expected: Shelf = {
    marks: { dune: "want" },
    links: [
      { ...a, title: "Первая локально" },
      { ...d, title: "Четвёртая из другой вкладки" },
      { ...c, title: "Третья локально" },
    ],
    pending: {},
  };
  expect(store.getState()).toEqual({ shelf: expected, saved: true });
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(expected));
});

test("перенос не возвращает отметку, если другая вкладка завершила перенос во время загрузки адресов", async () => {
  const disk = storage({ [LEGACY_KEY]: JSON.stringify({ Дюна: "want" }) });
  const store = createShelfStore(disk);
  const result = Promise.withResolvers<Record<string, string>>();
  const started = Promise.withResolvers<void>();
  const loadSlugs = vi.fn(() => {
    started.resolve();
    return result.promise;
  });

  const migration = store.migrate(loadSlugs);
  await Promise.race([started.promise, migration]);

  const other = setMark(emptyShelf(), "metro", "on");
  disk.data.set(SHELF_KEY, exportShelf(other));
  disk.data.set(MIGRATED_KEY, "1");
  result.resolve({ Дюна: "dune" });
  await migration;

  expect(store.getState()).toEqual({ shelf: other, saved: true });
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(other));
});

test("parseShelf и importShelf подставляют имя хоста вместо пустого названия ссылки", () => {
  const blank = { url: "https://www.example.org:8080/show", title: "  " };
  const empty = { url: "https://example.net/a", title: "" };
  const expectedLinks = [
    { url: blank.url, title: "www.example.org" },
    { url: empty.url, title: "example.net" },
  ];
  expect(
    parseShelf(JSON.stringify({ marks: {}, pending: {}, links: [blank, empty] })).links,
  ).toEqual(expectedLinks);
  expect(
    importShelf(
      emptyShelf(),
      JSON.stringify({
        app: "na-sluh",
        version: 1,
        marks: {},
        pending: {},
        links: [blank, empty],
      }),
    ),
  ).toEqual({
    ok: true,
    shelf: { marks: {}, pending: {}, links: expectedLinks },
  });
});
