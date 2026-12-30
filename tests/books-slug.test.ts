import { expect, test } from "vitest";
import { chooseSlug } from "@/books/collect";

test("свободный слаг берётся из названия, занятый — с автором и номером", () => {
  expect(chooseSlug("«Ёж»", "Петров Пётр", new Set())).toBe("ezh");
  const used = new Set(["ezh"]);
  expect(chooseSlug("Ёж", "Петров Пётр", used)).toBe("ezh-petrov-petr");
  used.add("ezh-petrov-petr");
  expect(chooseSlug("Ёж", "Петров Пётр", used)).toBe("ezh-petrov-petr-2");
  used.add("ezh-petrov-petr-2");
  expect(chooseSlug("Ёж", "Петров Пётр", used)).toBe("ezh-petrov-petr-3");
});

test("слаг не длиннее 180 символов и не кончается дефисом", () => {
  const long = chooseSlug("a".repeat(300), "Иванов Иван", new Set());
  expect(long.length).toBeLessThanOrEqual(180);
  expect(long.endsWith("-")).toBe(false);
  const boundary = chooseSlug(`${"a".repeat(179)} ${"b".repeat(50)}`, "Иванов Иван", new Set());
  expect(boundary.length).toBeLessThanOrEqual(180);
  expect(boundary.endsWith("-")).toBe(false);
});

test("разные книги с общим началом длинного названия получают разные слаги", () => {
  const used = new Set<string>();
  const first = chooseSlug(`${"x".repeat(300)} один`, "Иванов Иван", used);
  used.add(first);
  const second = chooseSlug(`${"x".repeat(300)} два`, "Иванов Иван", used);
  used.add(second);
  const third = chooseSlug(`${"x".repeat(300)} три`, "Иванов Иван", used);
  expect(new Set([first, second, third]).size).toBe(3);
  for (const slug of [first, second, third]) {
    expect(slug.length).toBeLessThanOrEqual(180);
    expect(slug.endsWith("-")).toBe(false);
  }
});

test("служебные слова не становятся адресом книги", () => {
  const reserved = new Set(["constructor", "prototype", "tostring", "toString", "__proto__"]);
  for (const title of ["constructor", "prototype", "toString", "tostring"]) {
    const slug = chooseSlug(title, "Иванов Иван", new Set());
    expect(reserved.has(slug)).toBe(false);
    expect(slug.length).toBeGreaterThan(0);
  }
});
