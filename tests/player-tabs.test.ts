import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Track } from "@/player/state";

const PLAYER_KEY = "na-sluh:player:v1";

class FakeAudio extends EventTarget {
  currentTime = 0;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  paused = true;
  ended = false;
  readyState = 0;
  error: MediaError | null = null;
  seeking = false;
  duration = Number.NaN;
  preload = "";
  private source = "";

  constructor() {
    super();
    audios.push(this);
  }

  get src(): string {
    return this.source;
  }

  set src(value: string) {
    this.source = value;
    this.readyState = 0;
    this.currentTime = 0;
    this.paused = true;
    this.ended = false;
  }

  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  load(): void {
    this.readyState = 0;
  }

  removeAttribute(name: string): void {
    if (name === "src") this.source = "";
  }
}

interface FakeStorage {
  data: Map<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface SavedData {
  speed: number;
  positions: Record<string, { at: number; savedAt: number }>;
}

function makeStorage(): FakeStorage {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

const track: Track = {
  id: 1,
  slug: "track-1",
  show: "Шоу 1",
  title: "Выпуск 1",
  audioUrl: "https://example.test/1.mp3",
  pageUrl: "https://example.test/1",
  durationSeconds: 6000,
};

let audios: FakeAudio[] = [];
let storage: FakeStorage;
let pagehide: EventListener[] = [];

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  audios = [];
  storage = makeStorage();
  pagehide = [];
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("HTMLMediaElement", { HAVE_FUTURE_DATA: 3 });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("window", {
    localStorage: storage,
    addEventListener(type: string, listener: EventListener) {
      if (type === "pagehide") pagehide.push(listener);
    },
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function onlyAudio(): FakeAudio {
  const [audio] = audios;
  if (audio === undefined) throw new Error("Audio was not created");
  return audio;
}

function readSaved(): SavedData {
  const raw = storage.getItem(PLAYER_KEY);
  if (raw === null) return { speed: 1, positions: {} };
  return JSON.parse(raw) as SavedData;
}

function writeSaved(saved: SavedData): void {
  storage.setItem(PLAYER_KEY, JSON.stringify(saved));
}

function seedOtherTab(id: number, at: number): void {
  const saved = readSaved();
  saved.positions[String(id)] = { at, savedAt: Date.now() };
  writeSaved(saved);
}

function startPlaying(audio: FakeAudio): void {
  audio.readyState = 4;
  audio.dispatchEvent(new Event("playing"));
}

function firePageHide(): void {
  for (const listener of pagehide) listener(new Event("pagehide"));
}

async function pausedAt(position: number) {
  const { getState, pause, seek, toggleTrack } = await import("@/player/player");
  toggleTrack([track], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  seek(position);
  pause();
  expect(getState().status).toBe("paused");
  expect(readSaved().positions["1"]?.at).toBe(position);
  return { getState, pause, seek, toggleTrack };
}

test("уход со страницы не затирает более новую закладку другой вкладки", async () => {
  await pausedAt(120);
  vi.advanceTimersByTime(1000);
  seedOtherTab(1, 700);

  firePageHide();

  expect(readSaved().positions["1"]?.at).toBe(700);
});

test("закрытие плеера не затирает более новую закладку другой вкладки", async () => {
  const { getState, pause, seek, toggleTrack } = await import("@/player/player");
  toggleTrack([track], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  seek(120);
  pause();
  expect(getState().status).toBe("paused");
  expect(readSaved().positions["1"]?.at).toBe(120);

  vi.advanceTimersByTime(1000);
  seedOtherTab(1, 700);

  const { close } = await import("@/player/player");
  close();

  expect(getState().status).toBe("off");
  expect(readSaved().positions["1"]?.at).toBe(700);
});

test("перемотка в этой вкладке после чужого сохранения записывается при закрытии", async () => {
  const { close, getState, pause, seek, toggleTrack } = await import("@/player/player");
  toggleTrack([track], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  seek(120);
  pause();
  expect(readSaved().positions["1"]?.at).toBe(120);

  vi.advanceTimersByTime(1000);
  seedOtherTab(1, 700);
  vi.advanceTimersByTime(1000);
  seek(300);
  close();

  expect(getState().status).toBe("off");
  expect(readSaved().positions["1"]?.at).toBe(300);
});

test("доигранная запись по-прежнему стирает закладку", async () => {
  const saved = readSaved();
  saved.positions["1"] = { at: 120, savedAt: 1000 };
  writeSaved(saved);
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([track], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  expect(getState().position).toBe(120);

  audio.readyState = 4;
  audio.dispatchEvent(new Event("ended"));

  expect(getState().status).toBe("ended");
  expect(readSaved().positions["1"]).toBeUndefined();
});
