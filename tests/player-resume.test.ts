import { describe, expect, it } from "vitest";
import { resumePoint } from "../src/player/resume";
import type { PlayerStorage } from "../src/player/store";

function storage(positions: Record<string, { at: number; savedAt: number }>): PlayerStorage {
  const value = JSON.stringify({ positions, speed: 1 });
  return {
    getItem: (key: string) => (key === "na-sluh:player:v1" ? value : null),
    setItem: () => {},
  } as PlayerStorage;
}

describe("с какой главы продолжать книгу", () => {
  it("берёт главу, сохранённую позже всех, а не первую по порядку", () => {
    const found = resumePoint(
      storage({ "11": { at: 40, savedAt: 100 }, "12": { at: 5, savedAt: 300 } }),
      [11, 12, 13],
    );

    expect(found).toEqual({ index: 1, position: 5, savedAt: 300 });
  });

  it("чужие записи не считаются, без своих ничего не предлагает", () => {
    expect(resumePoint(storage({ "99": { at: 40, savedAt: 100 } }), [11, 12])).toBeNull();
  });
});
