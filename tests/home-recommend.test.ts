import { expect, test } from "vitest";
import {
  ACTIVITIES,
  currentPick,
  nextSlug,
  otherPicks,
  poolFor,
  TIME_LABELS,
  TIME_MINUTES,
  wantedSitting,
} from "@/home/recommend";
import type { HomeEntry } from "@/home/types";

function makeEntry(id: number, patch: Partial<HomeEntry> = {}): HomeEntry {
  return {
    id,
    slug: `entry-${id}`,
    title: `Запись ${id}`,
    author: "Автор",
    note: null,
    kind: "audiobook",
    topic: "Тема",
    activities: ["cook"],
    sitting: "hour",
    addedOn: null,
    cover: null,
    color: null,
    link: {
      url: `https://example.com/${id}`,
      source: "Источник",
      paid: false,
      isSearch: false,
      durationMinutes: null,
    },
    ...patch,
  };
}

function ids(entries: HomeEntry[]): number[] {
  return entries.map((entry) => entry.id);
}

test("константы времени и подписи к ним совпадают", () => {
  expect(TIME_MINUTES).toEqual([20, 30, 45, 60, 90, 120]);
  expect(TIME_LABELS).toEqual(["20 минут", "30 минут", "45 минут", "1 час", "1,5 часа", "2 часа"]);
  expect(TIME_LABELS).toHaveLength(TIME_MINUTES.length);
});

test("виды занятий идут в заданном порядке с полными и краткими названиями", () => {
  expect(ACTIVITIES).toEqual([
    { id: "train", name: "Тренировка", short: "Спорт", heading: "Для тренировки" },
    { id: "cook", name: "Готовка", short: "Готовка", heading: "Для готовки" },
    { id: "clean", name: "Уборка", short: "Уборка", heading: "Для уборки" },
    { id: "work", name: "Работа за ПК", short: "За ПК", heading: "Для работы за ПК" },
    { id: "sleep", name: "Перед сном", short: "На ночь", heading: "Перед сном" },
  ]);
});

test.each([
  [0, "short"],
  [1, "short"],
  [2, "hour"],
  [3, "hour"],
  [4, "hour"],
  [5, "parts"],
] as const)("без кусков позиция слайдера %i требует посадку %s", (time, expected) => {
  expect(wantedSitting(time, false)).toBe(expected);
});

test("куски требуют посадку parts на любой позиции слайдера", () => {
  for (const time of [0, 1, 2, 3, 4, 5]) {
    expect(wantedSitting(time, true)).toBe("parts");
  }
});

test("poolFor оставляет записи с нужным занятием и посадкой", () => {
  const entries = [
    makeEntry(1, { activities: ["cook"], sitting: "short" }),
    makeEntry(2, { activities: ["train"], sitting: "short" }),
    makeEntry(3, { activities: ["cook"], sitting: "hour" }),
    makeEntry(4, { activities: ["cook", "train"], sitting: "short" }),
  ];
  const result = poolFor(entries, "cook", 0, false);
  expect(result.fallback).toBe(false);
  expect(ids(result.entries)).toEqual([1, 4]);
});

test("poolFor без подходящих занятий отдаёт пустой список без запасного варианта", () => {
  expect(poolFor([], "cook", 1, false)).toEqual({ entries: [], fallback: false });
  const other = [makeEntry(1, { activities: ["train"], sitting: "hour" })];
  expect(poolFor(other, "cook", 2, false)).toEqual({ entries: [], fallback: false });
});

test.each([
  {
    name: "нужен short, а есть hour, parts и null — берётся hour",
    sittings: ["hour", "parts", null],
    time: 0,
    pieces: false,
    expected: [1],
  },
  {
    name: "нужен short, hour нет — берётся parts",
    sittings: ["parts", null],
    time: 0,
    pieces: false,
    expected: [1],
  },
  {
    name: "нужен short, остался только null",
    sittings: [null],
    time: 0,
    pieces: false,
    expected: [1],
  },
  {
    name: "нужен hour, а есть short, parts и null — берётся short",
    sittings: ["short", "parts", null],
    time: 2,
    pieces: false,
    expected: [1],
  },
  {
    name: "нужен hour, short нет — берётся parts",
    sittings: ["parts", null],
    time: 2,
    pieces: false,
    expected: [1],
  },
  {
    name: "нужен hour, остался только null",
    sittings: [null],
    time: 2,
    pieces: false,
    expected: [1],
  },
  {
    name: "нужен parts, а есть hour, short и null — берётся hour",
    sittings: ["hour", "short", null],
    time: 5,
    pieces: false,
    expected: [1],
  },
  {
    name: "нужен parts, hour нет — берётся short",
    sittings: ["short", null],
    time: 5,
    pieces: false,
    expected: [1],
  },
  {
    name: "нужен parts, остался только null",
    sittings: [null],
    time: 5,
    pieces: false,
    expected: [1],
  },
  {
    name: "куски просят parts, а есть hour, short и null — берётся hour",
    sittings: ["hour", "short", null],
    time: 0,
    pieces: true,
    expected: [1],
  },
] as const)("poolFor берёт запасную группу: $name", ({ sittings, time, pieces, expected }) => {
  const entries = sittings.map((sitting, index) =>
    makeEntry(index + 1, { activities: ["cook"], sitting }),
  );
  const result = poolFor(entries, "cook", time, pieces);
  expect(result.fallback).toBe(true);
  expect(ids(result.entries)).toEqual([...expected]);
});

test("poolFor сортирует результат: обложка, новые даты, меньший id", () => {
  const cover = { src: "/covers/x.webp", width: 100, height: 100 };
  const entries = [
    makeEntry(10, { sitting: "hour", cover, addedOn: "2025-12-31" }),
    makeEntry(1, { sitting: "hour", cover, addedOn: "2026-01-05" }),
    makeEntry(8, { sitting: "hour", cover, addedOn: null }),
    makeEntry(4, { sitting: "hour", addedOn: "2026-01-10" }),
    makeEntry(5, { sitting: "hour", addedOn: "2026-01-10" }),
    makeEntry(6, { sitting: "hour", addedOn: "2026-01-02" }),
    makeEntry(3, { sitting: "hour", addedOn: null }),
  ];
  const result = poolFor(entries, "cook", 2, false);
  expect(result.fallback).toBe(false);
  expect(ids(result.entries)).toEqual([1, 10, 8, 4, 5, 6, 3]);
});

test("poolFor сохраняет порядок внутри запасной группы", () => {
  const cover = { src: "/covers/x.webp", width: 100, height: 100 };
  const entries = [
    makeEntry(1, { sitting: "hour", addedOn: null }),
    makeEntry(2, { sitting: "hour", addedOn: "2026-01-02" }),
    makeEntry(3, { sitting: "hour", cover, addedOn: "2026-01-01" }),
  ];
  const result = poolFor(entries, "cook", 0, false);
  expect(result.fallback).toBe(true);
  expect(ids(result.entries)).toEqual([3, 2, 1]);
});

test("poolFor не меняет исходный массив", () => {
  const entries: HomeEntry[] = [
    makeEntry(3, { sitting: "hour", addedOn: "2026-01-01" }),
    makeEntry(1, { sitting: "hour", addedOn: "2026-01-03" }),
    makeEntry(2, { sitting: "short", addedOn: "2026-01-02" }),
  ];
  Object.freeze(entries);
  const result = poolFor(entries, "cook", 2, false);
  expect(ids(entries)).toEqual([3, 1, 2]);
  expect(ids(result.entries)).toEqual([1, 3]);
  expect(result.fallback).toBe(false);
});

test("currentPick находит запись по адресу или берёт первую", () => {
  const a = makeEntry(1, { slug: "a" });
  const b = makeEntry(2, { slug: "b" });
  const c = makeEntry(3, { slug: "c" });
  const pool = [a, b, c];
  expect(currentPick(pool, "b")).toBe(b);
  expect(currentPick(pool, null)).toBe(a);
  expect(currentPick(pool, "missing")).toBe(a);
  expect(currentPick([], null)).toBeNull();
  expect(currentPick([], "a")).toBeNull();
});

test("nextSlug ведёт к следующей записи по кругу", () => {
  const pool = [
    makeEntry(1, { slug: "a" }),
    makeEntry(2, { slug: "b" }),
    makeEntry(3, { slug: "c" }),
  ];
  expect(nextSlug(pool, null)).toBe("b");
  expect(nextSlug(pool, "a")).toBe("b");
  expect(nextSlug(pool, "b")).toBe("c");
  expect(nextSlug(pool, "c")).toBe("a");
  expect(nextSlug(pool, "missing")).toBe("b");
  expect(nextSlug([], null)).toBeNull();
  expect(nextSlug([makeEntry(1, { slug: "only" })], null)).toBeNull();
  expect(nextSlug([makeEntry(1, { slug: "only" })], "only")).toBeNull();
  expect(nextSlug([makeEntry(1, { slug: "a" }), makeEntry(2, { slug: "b" })], "b")).toBe("a");
});

test("otherPicks берёт первые три записи, кроме выбранной", () => {
  const a = makeEntry(1);
  const b = makeEntry(2);
  const c = makeEntry(3);
  const d = makeEntry(4);
  const e = makeEntry(5);
  const pool = [a, b, c, d, e];
  expect(ids(otherPicks(pool, c))).toEqual([1, 2, 4]);
  expect(ids(otherPicks(pool, a))).toEqual([2, 3, 4]);
  expect(ids(otherPicks(pool, e))).toEqual([1, 2, 3]);
  expect(ids(otherPicks(pool, null))).toEqual([1, 2, 3]);
  expect(ids(otherPicks(pool, makeEntry(99)))).toEqual([1, 2, 3]);
  expect(ids(otherPicks([a, b], a))).toEqual([2]);
  expect(otherPicks([], null)).toEqual([]);
});
