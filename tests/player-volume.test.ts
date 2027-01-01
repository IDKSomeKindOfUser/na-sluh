import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Track } from "@/player/state";

const KEY = "na-sluh:volume:v1";

class FakeAudio extends EventTarget {
  volume = 1;
  src = "";
  currentTime = 0;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  paused = true;
  ended = false;
  readyState = 0;
  duration = Number.NaN;
  preload = "";

  constructor() {
    super();
    audios.push(this);
  }

  play(): Promise<void> {
    this.paused = false;
    return new Promise(() => undefined);
  }

  pause(): void {
    this.paused = true;
  }

  load(): void {}

  removeAttribute(name: string): void {
    if (name === "src") this.src = "";
  }
}

/** Like iOS Safari: the volume belongs to the phone buttons, a write changes nothing. */
class LockedAudio extends FakeAudio {
  constructor() {
    super();
    Object.defineProperty(this, "volume", { get: () => 1, set: () => undefined });
  }
}

const track: Track = {
  id: 1,
  slug: "track-1",
  show: "Шоу",
  title: "Выпуск",
  audioUrl: "https://example.test/1.mp3",
  pageUrl: "https://example.test/1",
  durationSeconds: 100,
};

let audios: FakeAudio[] = [];
let data: Map<string, string>;

function makeStorage() {
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  audios = [];
  data = new Map();
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("HTMLMediaElement", { HAVE_FUTURE_DATA: 3 });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("window", { localStorage: makeStorage(), addEventListener: () => undefined });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("без сохранённого значения громкость полная", async () => {
  const { getVolume, readVolume } = await import("@/player/volume");
  expect(getVolume()).toBe(1);
  expect(readVolume(makeStorage())).toBe(1);
});

test.each([
  "",
  "громко",
  "null",
  "-0.1",
  "1.5",
  "NaN",
  "Infinity",
  '"0.5"',
  "{}",
])("испорченное значение %j даёт полную громкость", async (raw) => {
  data.set(KEY, raw);
  const { readVolume } = await import("@/player/volume");
  expect(readVolume(makeStorage())).toBe(1);
});

test.each([
  0, 0.35, 1,
])("сохранённая громкость %j читается, в том числе после загрузки", async (volume) => {
  data.set(KEY, String(volume));
  const { getVolume, readVolume } = await import("@/player/volume");
  expect(readVolume(makeStorage())).toBe(volume);
  expect(getVolume()).toBe(volume);
});

test("setVolume держит значение от 0 до 1, сохраняет его и не принимает не числа", async () => {
  const { getVolume, setVolume } = await import("@/player/volume");
  setVolume(0.4);
  expect(getVolume()).toBe(0.4);
  expect(data.get(KEY)).toBe("0.4");
  setVolume(7);
  expect(getVolume()).toBe(1);
  setVolume(-1);
  expect(getVolume()).toBe(0);
  expect(data.get(KEY)).toBe("0");
  setVolume(Number.NaN);
  setVolume(Number.POSITIVE_INFINITY);
  expect(getVolume()).toBe(0);
  expect(data.get(KEY)).toBe("0");
});

test("подписчик узнаёт об изменении и перестаёт после отписки", async () => {
  const { setVolume, subscribeVolume } = await import("@/player/volume");
  const heard = vi.fn();
  const stop = subscribeVolume(heard);
  setVolume(0.5);
  expect(heard).toHaveBeenCalledTimes(1);
  setVolume(0.5);
  expect(heard).toHaveBeenCalledTimes(1);
  stop();
  setVolume(0.2);
  expect(heard).toHaveBeenCalledTimes(1);
});

test("закрытое хранилище не мешает менять громкость", async () => {
  vi.stubGlobal("window", {
    get localStorage(): never {
      throw new Error("Хранилище запрещено");
    },
    addEventListener: () => undefined,
  });
  const { getVolume, setVolume } = await import("@/player/volume");
  expect(getVolume()).toBe(1);
  setVolume(0.3);
  expect(getVolume()).toBe(0.3);
});

test("звук получает сохранённую громкость, меняет её на ходу и помнит после закрытия", async () => {
  data.set(KEY, "0.6");
  const { close, toggleTrack } = await import("@/player/player");
  const { setVolume } = await import("@/player/volume");

  toggleTrack([track], 0);
  const audio = audios[0];
  expect(audio?.volume).toBe(0.6);

  setVolume(0.25);
  expect(audio?.volume).toBe(0.25);

  close();
  toggleTrack([track], 0);
  expect(audios).toHaveLength(1);
  expect(audio?.volume).toBe(0.25);
});

test("громкость, выбранная до первого запуска, достаётся звуку", async () => {
  const { setVolume } = await import("@/player/volume");
  const { toggleTrack } = await import("@/player/player");
  setVolume(0.1);
  toggleTrack([track], 0);
  expect(audios[0]?.volume).toBe(0.1);
});

test("canSetVolume отличает браузер, где громкость меняется, от iOS", async () => {
  const { canSetVolume } = await import("@/player/volume");
  expect(canSetVolume()).toBe(true);
  vi.stubGlobal("Audio", LockedAudio);
  expect(canSetVolume()).toBe(false);
});
