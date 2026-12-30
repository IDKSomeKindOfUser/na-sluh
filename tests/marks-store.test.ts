import { expect, test, vi } from "vitest";
import { emptyShelf, exportShelf, setMark } from "@/marks/marks";
import { BROKEN_KEY, createShelfStore, LEGACY_KEY, MIGRATED_KEY, SHELF_KEY } from "@/marks/store";

function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const getItem = vi.fn((key: string) => data.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => {
    data.set(key, value);
  });
  return { data, getItem, setItem };
}

const legacy = JSON.stringify({ Дюна: "want" });
const slugs = { Дюна: "dune" };
const dune = setMark(emptyShelf(), "dune", "want");

test("пустая полка сохраняет ссылку на состояние до изменения", () => {
  const disk = storage();
  const store = createShelfStore(disk);
  const initial = store.getState();
  expect(initial).toEqual({ shelf: emptyShelf(), saved: true });
  expect(store.getState()).toBe(initial);
  store.refresh();
  expect(store.getState()).toBe(initial);
  expect(disk.setItem).not.toHaveBeenCalled();
});

test("update берёт последнюю полку из другой вкладки, сохраняет её и уведомляет подписчиков", () => {
  const disk = storage();
  const store = createShelfStore(disk);
  const initial = store.getState();
  const listener = vi.fn(() => store.getState());
  const unsubscribe = store.subscribe(listener);
  disk.data.set(SHELF_KEY, exportShelf(dune));

  store.update((shelf) => setMark(shelf, "metro", "on"));
  const expected = setMark(dune, "metro", "on");
  expect(store.getState()).not.toBe(initial);
  expect(store.getState()).toEqual({ shelf: expected, saved: true });
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(expected));
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener.mock.results[0]?.value).toBe(store.getState());

  unsubscribe();
  store.update((shelf) => setMark(shelf, "metro", null));
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(dune));
  expect(listener).toHaveBeenCalledTimes(1);
});

test("refresh уведомляет только при изменении содержимого полки", () => {
  const disk = storage({ [SHELF_KEY]: exportShelf(dune) });
  const store = createShelfStore(disk);
  const initial = store.getState();
  expect(initial.shelf).toEqual(dune);
  const listener = vi.fn();
  store.subscribe(listener);
  store.refresh();
  expect(store.getState()).toBe(initial);
  expect(listener).not.toHaveBeenCalled();

  disk.data.set(SHELF_KEY, exportShelf(setMark(dune, "dune", "done")));
  store.refresh();
  const changed = store.getState();
  expect(changed).not.toBe(initial);
  expect(changed.shelf.marks).toEqual({ dune: "done" });
  expect(listener).toHaveBeenCalledTimes(1);
  store.refresh();
  expect(store.getState()).toBe(changed);
  expect(listener).toHaveBeenCalledTimes(1);
});

test.each(["нет хранилища", "ошибка чтения"])("%s: изменения остаются в памяти", async (mode) => {
  const disk = storage();
  disk.getItem.mockImplementation(() => {
    throw new Error("Чтение запрещено");
  });
  const store = createShelfStore(mode === "нет хранилища" ? null : disk);
  expect(store.getState().shelf).toEqual(emptyShelf());
  store.refresh();
  await store.migrate(async () => slugs);
  store.update((shelf) => setMark(shelf, "dune", "want"));
  store.refresh();
  expect(store.getState()).toEqual({ shelf: dune, saved: false });
  expect(disk.setItem).not.toHaveBeenCalled();
});

test("после ошибок записи следующие изменения дополняют полку в памяти до успешного сохранения", () => {
  const disk = storage({ [SHELF_KEY]: exportShelf(dune) });
  const store = createShelfStore(disk);
  const fail = () => {
    throw new Error("Нет места");
  };
  disk.setItem.mockImplementationOnce(fail).mockImplementationOnce(fail);
  store.update((shelf) => setMark(shelf, "dune", "done"));
  const changed = setMark(dune, "dune", "done");
  expect(store.getState()).toEqual({ shelf: changed, saved: false });
  store.update((shelf) => setMark(shelf, "metro", "on"));
  const both = setMark(changed, "metro", "on");
  expect(store.getState()).toEqual({ shelf: both, saved: false });
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(dune));
  store.update((shelf) => setMark(shelf, "star", "no"));
  const saved = setMark(both, "star", "no");
  expect(store.getState()).toEqual({ shelf: saved, saved: true });
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(saved));
});

test.each([
  "",
  "{",
  "null",
  "[]",
  "42",
  '"строка"',
])("перед перезаписью нечитаемой полки %j сохраняется исходный текст", (raw) => {
  const disk = storage({ [SHELF_KEY]: raw });
  const store = createShelfStore(disk);
  expect(store.getState().shelf).toEqual(emptyShelf());
  store.update((shelf) => setMark(shelf, "dune", "want"));
  expect(disk.data.get(BROKEN_KEY)).toBe(raw);
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(dune));
  const keys = disk.setItem.mock.calls.map(([key]) => key);
  expect(keys.indexOf(BROKEN_KEY)).toBeLessThan(keys.indexOf(SHELF_KEY));
});

test("уже сохранённая копия повреждённой полки не перезаписывается", () => {
  const disk = storage({ [SHELF_KEY]: "{", [BROKEN_KEY]: "старая копия" });
  createShelfStore(disk).update((shelf) => setMark(shelf, "dune", "want"));
  expect(disk.data.get(BROKEN_KEY)).toBe("старая копия");
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(dune));
});

test("без старых данных или после переноса без ожидающих названий адреса не запрашиваются", async () => {
  const loadSlugs = vi.fn(async () => slugs);
  await createShelfStore(storage()).migrate(loadSlugs);
  const disk = storage({ [LEGACY_KEY]: legacy, [MIGRATED_KEY]: "1" });
  await createShelfStore(disk).migrate(loadSlugs);
  expect(loadSlugs).not.toHaveBeenCalled();
});

test("перенос сохраняет все статусы и неизвестные названия, ставит флаг после записи полки", async () => {
  const old = JSON.stringify({
    Дюна: "want",
    Метро: "on",
    Море: "done",
    Луна: "no",
    Звезда: "on",
    Ошибка: "bad",
  });
  const disk = storage({ [LEGACY_KEY]: old });
  const store = createShelfStore(disk);
  await store.migrate(async () => ({ ...slugs, Метро: "metro", Море: "sea", Луна: "moon" }));
  const shelf = {
    marks: { dune: "want", metro: "on", sea: "done", moon: "no" },
    links: [],
    pending: { Звезда: "on" },
  } as const;
  expect(store.getState()).toEqual({ shelf, saved: true });
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(store.getState().shelf));
  expect(disk.data.get(LEGACY_KEY)).toBe(old);
  expect(disk.data.get(MIGRATED_KEY)).toBe("1");
  const keys = disk.setItem.mock.calls.map(([key]) => key);
  expect(keys.indexOf(SHELF_KEY)).toBeLessThan(keys.indexOf(MIGRATED_KEY));
  expect(keys).not.toContain(LEGACY_KEY);
});

test("после удаления отметки новая вкладка не возвращает её из старых данных", async () => {
  const disk = storage({ [LEGACY_KEY]: legacy });
  const store = createShelfStore(disk);
  await store.migrate(async () => slugs);
  expect(store.getState().shelf).toEqual(dune);
  store.update((shelf) => setMark(shelf, "dune", null));
  const next = createShelfStore(disk);
  await next.migrate(async () => slugs);
  expect(next.getState().shelf).toEqual(emptyShelf());
  expect(disk.data.get(LEGACY_KEY)).toBe(legacy);
});

test("после ошибки загрузки адресов перенос ничего не пишет и повторяется при следующем вызове", async () => {
  const disk = storage({ [LEGACY_KEY]: legacy });
  const store = createShelfStore(disk);
  const loadSlugs = vi.fn(async () => slugs).mockRejectedValueOnce(new Error("Нет связи"));
  await store.migrate(loadSlugs);
  expect(loadSlugs).toHaveBeenCalledTimes(1);
  expect(disk.setItem).not.toHaveBeenCalled();
  expect(disk.data.has(MIGRATED_KEY)).toBe(false);
  await store.migrate(loadSlugs);
  expect(loadSlugs).toHaveBeenCalledTimes(2);
  expect(store.getState().shelf).toEqual(dune);
  expect(disk.data.get(MIGRATED_KEY)).toBe("1");
});

test("отметка пользователя во время загрузки адресов важнее старой", async () => {
  const disk = storage({ [LEGACY_KEY]: JSON.stringify({ Дюна: "want", Метро: "on" }) });
  const store = createShelfStore(disk);
  const result = Promise.withResolvers<Record<string, string>>();
  const started = Promise.withResolvers<void>();
  const loadSlugs = vi.fn(() => {
    started.resolve();
    return result.promise;
  });
  const migration = store.migrate(loadSlugs);
  await Promise.race([started.promise, migration]);
  expect(loadSlugs).toHaveBeenCalledTimes(1);
  store.update((shelf) => setMark(shelf, "dune", "done"));
  result.resolve({ ...slugs, Метро: "metro" });
  await migration;
  expect(store.getState().shelf.marks).toEqual({ dune: "done", metro: "on" });
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(store.getState().shelf));
});

test("ошибка записи при переносе оставляет отметки в памяти без флага переноса", async () => {
  const disk = storage({ [LEGACY_KEY]: legacy });
  disk.setItem.mockImplementation((key, value) => {
    if (key === SHELF_KEY) throw new Error("Нет места");
    disk.data.set(key, value);
  });
  const store = createShelfStore(disk);
  await store.migrate(async () => slugs);
  expect(store.getState()).toEqual({ shelf: dune, saved: false });
  expect(disk.data.has(MIGRATED_KEY)).toBe(false);
  expect(disk.data.get(LEGACY_KEY)).toBe(legacy);
});

test("после переноса разрешаются ожидающие названия без повторного чтения старых отметок", async () => {
  const disk = storage({
    [LEGACY_KEY]: legacy,
    [MIGRATED_KEY]: "1",
    [SHELF_KEY]: exportShelf({ ...emptyShelf(), pending: { Метро: "on", Луна: "no" } }),
  });
  const store = createShelfStore(disk);
  const loadSlugs = vi.fn(async () => ({ ...slugs, Метро: "metro" }));
  await store.migrate(loadSlugs);
  expect(loadSlugs).toHaveBeenCalledTimes(1);
  expect(store.getState().shelf).toEqual({
    marks: { metro: "on" },
    pending: { Луна: "no" },
    links: [],
  });
  expect(disk.data.get(SHELF_KEY)).toBe(exportShelf(store.getState().shelf));
});

test("два одновременных переноса запрашивают адреса один раз", async () => {
  const disk = storage({ [LEGACY_KEY]: legacy });
  const store = createShelfStore(disk);
  const result = Promise.withResolvers<Record<string, string>>();
  const loadSlugs = vi.fn(() => result.promise);
  const first = store.migrate(loadSlugs);
  const second = store.migrate(loadSlugs);
  result.resolve(slugs);
  await Promise.all([first, second]);
  expect(loadSlugs).toHaveBeenCalledTimes(1);
  expect(store.getState().shelf).toEqual(dune);
});
