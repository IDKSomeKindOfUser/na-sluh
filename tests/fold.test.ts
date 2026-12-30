import { expect, test } from "vitest";
import { mergePresence, type PresenceEntry } from "@/components/fold";

const keyOf = (item: string) => item;

function live(...keys: string[]): PresenceEntry<string>[] {
  return keys.map((key) => ({ key, item: key, leaving: false, fresh: false }));
}

function mapOf(entries: PresenceEntry<string>[]): Map<string, string> {
  return new Map(entries.map((entry) => [entry.key, entry.item]));
}

test("order change puts live rows in the wanted order", () => {
  const entries = live("a", "b");
  const next = mergePresence(entries, ["b", "a"], keyOf, mapOf(entries));
  expect(next).not.toBe(entries);
  expect(next.map((entry) => entry.key)).toEqual(["b", "a"]);
  expect(next.every((entry) => !entry.leaving)).toBe(true);
});

test("removal in the middle keeps the leaving row between its former neighbours", () => {
  const entries = live("a", "b", "c");
  const next = mergePresence(entries, ["a", "c"], keyOf, mapOf(entries));
  expect(next.map((entry) => entry.key)).toEqual(["a", "b", "c"]);
  expect(next.map((entry) => entry.leaving)).toEqual([false, true, false]);
  const leaving = next[1];
  expect(leaving?.item).toBe("b");
  expect(leaving).not.toBe(entries[1]);
  expect(next[0]).toBe(entries[0]);
  expect(next[2]).toBe(entries[2]);
});

test("a leaving row that returns before the end is reused as live", () => {
  const entries = live("a", "b", "c");
  const leaving = mergePresence(entries, ["a", "c"], keyOf, mapOf(entries));
  expect(leaving[1]?.leaving).toBe(true);
  const returned = mergePresence(leaving, ["a", "b", "c"], keyOf, mapOf(entries));
  expect(returned.map((entry) => entry.key)).toEqual(["a", "b", "c"]);
  expect(returned.map((entry) => entry.leaving)).toEqual([false, false, false]);
  expect(returned[1]?.item).toBe("b");
});

test("two leaving rows in a row keep their order and place", () => {
  const entries = live("a", "b", "c", "d");
  const next = mergePresence(entries, ["a", "d"], keyOf, mapOf(entries));
  expect(next.map((entry) => entry.key)).toEqual(["a", "b", "c", "d"]);
  expect(next.map((entry) => entry.leaving)).toEqual([false, true, true, false]);
  expect(next[1]?.item).toBe("b");
  expect(next[2]?.item).toBe("c");
});

test("no change returns the same reference", () => {
  const entries = live("a", "b");
  const next = mergePresence(entries, ["a", "b"], keyOf, mapOf(entries));
  expect(next).toBe(entries);

  const removal = mergePresence(entries, ["a"], keyOf, mapOf(entries));
  const again = mergePresence(removal, ["a"], keyOf, mapOf(entries));
  expect(again).toBe(removal);
});

test("re-adding a removed row follows the wanted order instead of looping", () => {
  const entries = live("a", "b");
  const removed = mergePresence(entries, ["b"], keyOf, mapOf(entries));
  expect(removed.map((entry) => entry.key)).toEqual(["a", "b"]);
  expect(removed[0]?.leaving).toBe(true);

  const back = mergePresence(removed, ["b", "a"], keyOf, mapOf(entries));
  expect(back.map((entry) => entry.key)).toEqual(["b", "a"]);
  expect(back.every((entry) => !entry.leaving)).toBe(true);
  expect(mergePresence(back, ["b", "a"], keyOf, mapOf(entries))).toBe(back);
});

test("a row leaving before every live row stays at the start", () => {
  const entries = live("a", "b", "c");
  const next = mergePresence(entries, ["b", "c"], keyOf, mapOf(entries));
  expect(next.map((entry) => entry.key)).toEqual(["a", "b", "c"]);
  expect(next.map((entry) => entry.leaving)).toEqual([true, false, false]);
});
