import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("заблокированный localStorage не роняет player, store и resumePoint", async () => {
  vi.stubGlobal("window", {
    get localStorage(): Storage {
      throw new Error("storage blocked");
    },
    addEventListener() {
      // The player listens for pagehide only.
    },
  });

  // Node has no audio element; this one only accepts what the player asks of it.
  vi.stubGlobal(
    "Audio",
    class {
      addEventListener() {}
      pause() {}
      load() {}
      play() {
        return new Promise(() => {});
      }
    },
  );

  const { browserStorage, readPlayer, savePosition } = await import("@/player/store");
  const { resumePoint } = await import("@/player/resume");
  const { getState, toggleTrack } = await import("@/player/player");

  expect(browserStorage).toBeDefined();
  expect(typeof browserStorage.getItem).toBe("function");
  expect(typeof browserStorage.setItem).toBe("function");
  expect(() => browserStorage.getItem("key")).toThrow();
  expect(readPlayer(browserStorage)).toEqual({ speed: 1, positions: {} });
  expect(() => savePosition(browserStorage, 1, 42, 5400, 1000)).not.toThrow();
  expect(resumePoint(browserStorage, [1])).toBeNull();

  const track = {
    id: 1,
    slug: "book-1",
    show: "Автор",
    title: "Глава",
    audioUrl: "https://example.test/audio.mp3",
    pageUrl: "https://example.test/book",
    durationSeconds: 5400,
  };
  expect(() => toggleTrack([track], 0)).not.toThrow();
  expect(getState().status).toBe("loading");
});
