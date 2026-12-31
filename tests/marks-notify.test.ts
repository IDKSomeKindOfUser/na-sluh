import { expect, test, vi } from "vitest";
import { emptyShelf, exportShelf, setMark } from "@/marks/marks";
import { createShelfStore, SHELF_KEY } from "@/marks/store";

function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const getItem = vi.fn((key: string) => data.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => {
    data.set(key, value);
  });
  return { data, getItem, setItem };
}

const dune = setMark(emptyShelf(), "dune", "want");
const readError = () => {
  throw new Error("Чтение запрещено");
};

test("ошибка чтения при refresh уведомляет подписчика один раз", () => {
  const disk = storage({ [SHELF_KEY]: exportShelf(dune) });
  const store = createShelfStore(disk);
  const listener = vi.fn(() => store.getState());
  store.subscribe(listener);
  expect(store.getState()).toEqual({ shelf: dune, saved: true });

  disk.getItem.mockImplementation(readError);
  store.refresh();
  expect(store.getState()).toEqual({ shelf: dune, saved: false });
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener.mock.results[0]?.value).toBe(store.getState());

  store.refresh();
  expect(listener).toHaveBeenCalledTimes(1);
});

test("ошибка чтения при update уведомляет подписчика один раз", () => {
  const disk = storage({ [SHELF_KEY]: exportShelf(dune) });
  const store = createShelfStore(disk);
  const listener = vi.fn();
  store.subscribe(listener);

  disk.getItem.mockImplementation(readError);
  store.update((shelf) => setMark(shelf, "dune", "done"));
  expect(store.getState().shelf.marks).toEqual({ dune: "done" });
  expect(store.getState().saved).toBe(false);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(disk.setItem).not.toHaveBeenCalled();
});

test("ошибка чтения при migrate уведомляет подписчика один раз", async () => {
  const disk = storage({ [SHELF_KEY]: exportShelf(dune) });
  const store = createShelfStore(disk);
  const listener = vi.fn();
  store.subscribe(listener);
  const loadSlugs = vi.fn(async () => ({}));

  disk.getItem.mockImplementation(readError);
  await store.migrate(loadSlugs);
  expect(store.getState()).toEqual({ shelf: dune, saved: false });
  expect(listener).toHaveBeenCalledTimes(1);
  expect(loadSlugs).not.toHaveBeenCalled();
});
