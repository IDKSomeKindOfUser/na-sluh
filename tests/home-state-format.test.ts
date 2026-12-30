import { expect, test } from "vitest";
import { DEFAULT_COLOR, formatDuration, inkFor, KIND_LABELS, titleSize } from "@/home/format";
import { parseState, stateHref } from "@/home/state";
import type { HomeState } from "@/home/types";

const DEFAULT_STATE: HomeState = {
  activity: "cook",
  time: 1,
  pieces: false,
  slug: null,
};

test("parseState без параметров отдаёт значения по умолчанию", () => {
  expect(parseState({})).toEqual(DEFAULT_STATE);
  expect(
    parseState({ do: undefined, time: undefined, pieces: undefined, pick: undefined }),
  ).toEqual(DEFAULT_STATE);
});

test.each([
  "train",
  "cook",
  "clean",
  "work",
  "sleep",
] as const)("parseState принимает занятие %s", (activity) => {
  expect(parseState({ do: activity })).toEqual({ ...DEFAULT_STATE, activity });
});

test.each([
  ["20", 0],
  ["30", 1],
  ["45", 2],
  ["60", 3],
  ["90", 4],
  ["120", 5],
] as const)("parseState превращает %s минут в позицию %i", (value, time) => {
  expect(parseState({ time: value })).toEqual({ ...DEFAULT_STATE, time });
});

test("parseState разбирает все поля вместе", () => {
  expect(parseState({ do: "work", time: "90", pieces: "1", pick: "metro-2033" })).toEqual({
    activity: "work",
    time: 4,
    pieces: true,
    slug: "metro-2033",
  });
});

test("parseState заменяет неизвестные значения значением по умолчанию своего поля", () => {
  expect(parseState({ do: "fly" })).toEqual(DEFAULT_STATE);
  expect(parseState({ time: "10" })).toEqual(DEFAULT_STATE);
  expect(parseState({ time: "0" })).toEqual(DEFAULT_STATE);
  expect(parseState({ time: "abc" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pieces: "0" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pieces: "true" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pieces: "" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pick: "Dune" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pick: "" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pick: "dune_x" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pick: "dune x" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pick: "дюна" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pick: "dune!" })).toEqual(DEFAULT_STATE);
  expect(parseState({ pick: "a".repeat(201) })).toEqual(DEFAULT_STATE);
});

test("ошибка в одном поле не сбрасывает остальные", () => {
  expect(parseState({ do: "train", time: "abc", pieces: "1", pick: "BAD" })).toEqual({
    activity: "train",
    time: 1,
    pieces: true,
    slug: null,
  });
});

test("parseState отбрасывает повторяющиеся параметры-массивы", () => {
  expect(parseState({ do: ["train", "cook"] })).toEqual(DEFAULT_STATE);
  expect(parseState({ do: ["train"] })).toEqual(DEFAULT_STATE);
  expect(parseState({ time: ["60", "20"] })).toEqual(DEFAULT_STATE);
  expect(parseState({ time: ["60"] })).toEqual(DEFAULT_STATE);
  expect(parseState({ pieces: ["1"] })).toEqual(DEFAULT_STATE);
  expect(parseState({ pieces: ["1", "1"] })).toEqual(DEFAULT_STATE);
  expect(parseState({ pick: ["dune"] })).toEqual(DEFAULT_STATE);
  expect(parseState({ pick: ["dune", "metro"] })).toEqual(DEFAULT_STATE);
});

test("parseState принимает адреса записей из строчных латинских букв, цифр и дефиса", () => {
  expect(parseState({ pick: "dune" }).slug).toBe("dune");
  expect(parseState({ pick: "metro-2033" }).slug).toBe("metro-2033");
  expect(parseState({ pick: "a" }).slug).toBe("a");
  expect(parseState({ pick: "0" }).slug).toBe("0");
  expect(parseState({ pick: "a".repeat(200) }).slug).toBe("a".repeat(200));
});

test("stateHref по умолчанию ведёт на главную", () => {
  expect(stateHref(DEFAULT_STATE)).toBe("/");
});

test("stateHref выводит все поля в заданном порядке", () => {
  expect(stateHref({ activity: "train", time: 3, pieces: true, slug: "dune" })).toBe(
    "/?do=train&time=60&pieces=1&pick=dune",
  );
  expect(stateHref({ activity: "sleep", time: 5, pieces: true, slug: "metro-2033" })).toBe(
    "/?do=sleep&time=120&pieces=1&pick=metro-2033",
  );
});

test.each([
  "train",
  "clean",
  "work",
  "sleep",
] as const)("stateHref выводит занятие %s", (activity) => {
  expect(stateHref({ ...DEFAULT_STATE, activity })).toBe(`/?do=${activity}`);
});

test("stateHref переводит позицию времени в минуты", () => {
  const cases: [number, string][] = [
    [0, "/?time=20"],
    [2, "/?time=45"],
    [3, "/?time=60"],
    [4, "/?time=90"],
    [5, "/?time=120"],
  ];
  for (const [time, href] of cases) {
    expect(stateHref({ ...DEFAULT_STATE, time })).toBe(href);
  }
});

test("stateHref выводит только значения не по умолчанию в порядке полей", () => {
  expect(stateHref({ activity: "cook", time: 1, pieces: true, slug: null })).toBe("/?pieces=1");
  expect(stateHref({ activity: "cook", time: 1, pieces: false, slug: "dune" })).toBe("/?pick=dune");
  expect(stateHref({ activity: "cook", time: 4, pieces: false, slug: "dune" })).toBe(
    "/?time=90&pick=dune",
  );
  expect(stateHref({ activity: "train", time: 1, pieces: true, slug: null })).toBe(
    "/?do=train&pieces=1",
  );
  expect(stateHref({ activity: "sleep", time: 1, pieces: true, slug: "a" })).toBe(
    "/?do=sleep&pieces=1&pick=a",
  );
  expect(stateHref({ activity: "clean", time: 5, pieces: false, slug: "b" })).toBe(
    "/?do=clean&time=120&pick=b",
  );
});

test("цвет по умолчанию и подписи видов записей", () => {
  expect(DEFAULT_COLOR).toBe("#086775");
  expect(KIND_LABELS).toEqual({
    podcast: "Подкаст",
    youtube: "YouTube на слух",
    audiobook: "Аудиокнига",
    audio_drama: "Аудиоспектакль",
  });
});

test.each([
  ["#000000", "#ffffff"],
  ["#111111", "#ffffff"],
  ["#086775", "#ffffff"],
  ["#767676", "#ffffff"],
  ["#eeeeee", "#111111"],
  ["#808080", "#111111"],
  ["#777777", "#000000"],
  ["#797979", "#000000"],
  ["#ffffff", "#111111"],
] as const)("inkFor подбирает читаемый цвет текста для фона %s", (color, expected) => {
  expect(inkFor(color)).toBe(expected);
});

test.each([
  [45, "45 мин"],
  [60, "1 ч"],
  [125, "2 ч 5 мин"],
  [1, "1 мин"],
  [59, "59 мин"],
  [61, "1 ч 1 мин"],
  [90, "1 ч 30 мин"],
  [120, "2 ч"],
  [180, "3 ч"],
] as const)("formatDuration превращает %i минут в %s", (minutes, expected) => {
  expect(formatDuration(minutes)).toBe(expected);
});

test.each([
  ["", ""],
  ["Метро 2033", ""],
  ["Короткий заголовок", "long"],
  ["абвгд абвгд абвг", ""],
  ["абвгд абвгд абвгд", "long"],
  ["абвгд абвгд абвгд абвгд а", "long"],
  ["абвгд абвгд абвгд абвгд аб", "longer"],
  ["а".repeat(9), ""],
  ["а".repeat(10), "long"],
  ["а".repeat(12), "long"],
  ["а".repeat(13), "longer"],
  [`я ${"а".repeat(10)}`, "long"],
  [`я ${"а".repeat(13)}`, "longer"],
  [`мама папа ${"а".repeat(12)}`, "long"],
] as const)("titleSize подбирает размер для заголовка %j", (title, expected) => {
  expect(titleSize(title)).toBe(expected);
});
