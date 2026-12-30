import { expect, test, vi } from "vitest";
import { emptyShelf, exportShelf, importShelf, setMark } from "@/marks/marks";
import { createShelfStore, SHELF_KEY } from "@/marks/store";

function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const getItem = vi.fn((key: string) => data.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => {
    data.set(key, value);
  });
  return { data, getItem, setItem };
}

test("отклонённый импорт файла не создаёт ключ полки и ничего не пишет", () => {
  const disk = storage();
  const store = createShelfStore(disk);
  const initial = store.getState();

  store.update((shelf) => {
    const result = importShelf(shelf, "{");
    return result.ok ? result.shelf : shelf;
  });

  expect(disk.setItem).not.toHaveBeenCalled();
  expect(disk.data.has(SHELF_KEY)).toBe(false);
  expect(store.getState()).toEqual({ shelf: initial.shelf, saved: true });
});

test("та же самая сохранённая полка не перезаписывается в хранилище", () => {
  const dune = setMark(emptyShelf(), "dune", "want");
  const disk = storage({ [SHELF_KEY]: exportShelf(dune) });
  const store = createShelfStore(disk);

  store.update((shelf) => shelf);

  expect(disk.setItem).not.toHaveBeenCalled();
  expect(store.getState()).toEqual({ shelf: dune, saved: true });
});
