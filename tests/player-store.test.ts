import { expect, test } from "vitest";
import {
  type PlayerStorage,
  readPlayer,
  savedPosition,
  savePosition,
  saveSpeed,
} from "@/player/store";

const KEY = "na-sluh:player:v1";
const defaults = { speed: 1, positions: {} };

function memory(raw?: string) {
  const data = new Map<string, string>();
  if (raw !== undefined) data.set(KEY, raw);
  const reads: string[] = [];
  const writes: string[] = [];
  const storage: PlayerStorage = {
    getItem(key) {
      reads.push(key);
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      writes.push(key);
      data.set(key, value);
    },
  };
  return { storage, data, reads, writes };
}

test("readPlayer без сохранённых данных возвращает значения по умолчанию", () => {
  const disk = memory();
  expect(readPlayer(disk.storage)).toEqual(defaults);
  expect(disk.reads).toEqual([KEY]);
});

test("readPlayer на повреждённых и чужих данных возвращает значения по умолчанию", () => {
  for (const raw of ["", "{", "null", "[]", "42", '"строка"']) {
    expect(readPlayer(memory(raw).storage)).toEqual(defaults);
  }
});

test("readPlayer при ошибке чтения возвращает значения по умолчанию", () => {
  const storage: PlayerStorage = {
    getItem() {
      throw new Error("Чтение запрещено");
    },
    setItem: () => undefined,
  };
  expect(readPlayer(storage)).toEqual(defaults);
});

test("readPlayer сохраняет скорость и записи позиций", () => {
  const raw = JSON.stringify({
    speed: 1.5,
    positions: { "7": { at: 42, savedAt: 1000 } },
  });
  expect(readPlayer(memory(raw).storage)).toEqual({
    speed: 1.5,
    positions: { "7": { at: 42, savedAt: 1000 } },
  });
});

test("readPlayer заменяет скорость вне SPEEDS на 1 и сохраняет позиции", () => {
  for (const speed of [0, 1.1, "1.5"]) {
    const raw = JSON.stringify({
      speed,
      positions: { "7": { at: 42, savedAt: 1000 } },
    });
    const player = readPlayer(memory(raw).storage);
    expect(player.speed).toBe(1);
    expect(player.positions).toEqual({ "7": { at: 42, savedAt: 1000 } });
  }
});

test.each([
  ["строкой", '{"at":"42","savedAt":100}'],
  ["отрицательным числом", '{"at":-5,"savedAt":100}'],
  ["NaN", '{"at":null,"savedAt":100}'],
])("readPlayer отбрасывает позицию с %s", (_label, record) => {
  const raw = `{"speed":1.5,"positions":{"7":${record}}}`;
  expect(readPlayer(memory(raw).storage).positions).toEqual({});
});

test("readPlayer сохраняет хорошие позиции рядом с плохими и не сбрасывает скорость", () => {
  const raw =
    '{"speed":1.25,"positions":{"1":"строка","2":{"at":42,"savedAt":1000},"3":{"at":-5,"savedAt":1000},"4":{"at":10,"savedAt":"1000"},"5":{"at":10,"savedAt":-1},"6":{"at":10,"savedAt":null},"7":{"at":30,"savedAt":2000}}}';
  expect(readPlayer(memory(raw).storage)).toEqual({
    speed: 1.25,
    positions: {
      "2": { at: 42, savedAt: 1000 },
      "7": { at: 30, savedAt: 2000 },
    },
  });
});

test("readPlayer безопасно пропускает ключ __proto__", () => {
  const raw =
    '{"speed":1,"positions":{"__proto__":{"at":5,"savedAt":1},"7":{"at":10,"savedAt":20}}}';
  const player = readPlayer(memory(raw).storage);
  expect(player.positions).toEqual({ "7": { at: 10, savedAt: 20 } });
  expect(Object.hasOwn(player.positions, "__proto__")).toBe(false);
  expect((player.positions as { at?: unknown }).at).toBeUndefined();
  expect(({} as { at?: unknown }).at).toBeUndefined();
});

test("savedPosition возвращает сохранённую позицию или 0", () => {
  expect(savedPosition(memory().storage, 7)).toBe(0);
  const raw = JSON.stringify({
    speed: 1,
    positions: { "7": { at: 42, savedAt: 1 }, "8": { at: 10, savedAt: 2 } },
  });
  const disk = memory(raw);
  expect(savedPosition(disk.storage, 7)).toBe(42);
  expect(savedPosition(disk.storage, 9)).toBe(0);
});

test("savePosition записывает позицию и время под общим ключом", () => {
  const disk = memory();
  savePosition(disk.storage, 7, 42, 100, 1000);
  expect(disk.writes).toEqual([KEY]);
  expect(JSON.parse(disk.data.get(KEY) ?? "")).toEqual({
    speed: 1,
    positions: { "7": { at: 42, savedAt: 1000 } },
  });
});

test("savePosition сохраняет скорость и другие записи", () => {
  const raw = JSON.stringify({
    speed: 1.75,
    positions: { "1": { at: 25, savedAt: 500 } },
  });
  const disk = memory(raw);
  savePosition(disk.storage, 7, 42, 100, 1000);
  expect(readPlayer(disk.storage)).toEqual({
    speed: 1.75,
    positions: {
      "1": { at: 25, savedAt: 500 },
      "7": { at: 42, savedAt: 1000 },
    },
  });
});

test("savePosition не хранит позицию меньше 10 секунд и удаляет старую запись", () => {
  const raw = JSON.stringify({
    speed: 1,
    positions: { "7": { at: 42, savedAt: 100 }, "8": { at: 50, savedAt: 100 } },
  });
  const disk = memory(raw);
  savePosition(disk.storage, 7, 9.99, 100, 2000);
  const player = readPlayer(disk.storage);
  expect(player.positions["7"]).toBeUndefined();
  expect(player.positions["8"]).toEqual({ at: 50, savedAt: 100 });
  expect(savedPosition(disk.storage, 7)).toBe(0);
  const fresh = memory();
  savePosition(fresh.storage, 7, 5, null, 2000);
  expect(savedPosition(fresh.storage, 7)).toBe(0);
});

test("savePosition сохраняет позицию ровно 10 секунд", () => {
  const disk = memory();
  savePosition(disk.storage, 7, 10, null, 1000);
  expect(savedPosition(disk.storage, 7)).toBe(10);
});

test("savePosition удаляет запись в последние 30 секунд", () => {
  const disk = memory(JSON.stringify({ speed: 1, positions: { "7": { at: 20, savedAt: 100 } } }));
  savePosition(disk.storage, 7, 95, 100, 2000);
  expect(savedPosition(disk.storage, 7)).toBe(0);
});

test.each([
  [1950, 0],
  [1930, 1930],
])("savePosition при длительности 2000 и позиции %i сохраняет %i", (position, expected) => {
  const disk = memory();
  savePosition(disk.storage, 7, position, 2000, 1000);
  expect(savedPosition(disk.storage, 7)).toBe(expected);
});

test("savePosition без длительности сохраняет большую позицию", () => {
  const disk = memory();
  savePosition(disk.storage, 7, 5000, null, 1000);
  expect(savedPosition(disk.storage, 7)).toBe(5000);
});

test("savePosition оставляет не больше 200 записей, удаляя самые старые по savedAt", () => {
  const positions: Record<string, { at: number; savedAt: number }> = {};
  for (let id = 0; id < 200; id += 1) {
    positions[String(id)] = { at: 50, savedAt: id };
  }
  const disk = memory(JSON.stringify({ speed: 1, positions }));
  savePosition(disk.storage, 999, 60, 1000, 500);
  const player = readPlayer(disk.storage);
  expect(Object.keys(player.positions)).toHaveLength(200);
  expect(player.positions["0"]).toBeUndefined();
  expect(player.positions["1"]).toEqual({ at: 50, savedAt: 1 });
  expect(player.positions["999"]).toEqual({ at: 60, savedAt: 500 });
});

test("savePosition не выбрасывает ошибку при переполнении хранилища", () => {
  const storage: PlayerStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error("Нет места");
    },
  };
  expect(() => savePosition(storage, 7, 42, 100, 1000)).not.toThrow();
});

test("saveSpeed сохраняет скорость и не теряет позиции", () => {
  const raw = JSON.stringify({
    speed: 1,
    positions: { "7": { at: 42, savedAt: 1000 } },
  });
  const disk = memory(raw);
  saveSpeed(disk.storage, 1.5);
  expect(disk.writes).toEqual([KEY]);
  expect(readPlayer(disk.storage)).toEqual({
    speed: 1.5,
    positions: { "7": { at: 42, savedAt: 1000 } },
  });
});
