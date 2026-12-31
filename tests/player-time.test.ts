import { expect, test } from "vitest";
import { formatClock } from "@/player/time";

test.each([
  [0, "0:00"],
  [65, "1:05"],
  [3600, "1:00:00"],
  [3725, "1:02:05"],
] as const)("%i секунд показываются как %s", (seconds, expected) => {
  expect(formatClock(seconds)).toBe(expected);
});

test("дробные секунды округляются вниз", () => {
  expect(formatClock(0.9)).toBe("0:00");
  expect(formatClock(65.99)).toBe("1:05");
});

test.each([
  -1,
  Number.NaN,
  Number.POSITIVE_INFINITY,
])("некорректное число секунд %s показывается как 0:00", (seconds) => {
  expect(formatClock(seconds)).toBe("0:00");
});
