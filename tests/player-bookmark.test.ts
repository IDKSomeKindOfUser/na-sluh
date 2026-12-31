import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Track } from "@/player/state";

const PLAYER_KEY = "na-sluh:player:v1";

interface PlayCall {
  src: string;
  resolve: () => void;
  reject: (error: unknown) => void;
}

class FakeAudio extends EventTarget {
  srcSets = 0;
  playCalls = 0;
  pauseCalls = 0;
  loadCalls = 0;
  removed: string[] = [];
  plays: PlayCall[] = [];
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
    this.srcSets += 1;
    this.readyState = 0;
    this.currentTime = 0;
    this.paused = true;
    this.ended = false;
  }

  play(): Promise<void> {
    this.playCalls += 1;
    this.paused = false;
    let resolve: () => void = () => undefined;
    let reject: (error: unknown) => void = () => undefined;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.plays.push({ src: this.source, resolve, reject });
    return promise;
  }

  pause(): void {
    this.pauseCalls += 1;
    this.paused = true;
  }

  load(): void {
    this.loadCalls += 1;
    this.readyState = 0;
  }

  removeAttribute(name: string): void {
    this.removed.push(name);
    if (name === "src") this.source = "";
  }
}

class FakeMediaMetadata {
  title = "";
  artist = "";
  album = "";
  artwork: MediaImage[] = [];

  constructor(init: MediaMetadataInit = {}) {
    this.title = init.title ?? "";
    this.artist = init.artist ?? "";
    this.album = init.album ?? "";
    this.artwork = init.artwork === undefined ? [] : [...init.artwork];
  }
}

type ActionHandler = (details: MediaSessionActionDetails) => void;

interface FakeMediaSession {
  metadata: FakeMediaMetadata | null;
  playbackState: MediaSessionPlaybackState;
  handlers: Map<string, ActionHandler>;
  setActionHandler(action: string, handler: ActionHandler): void;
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

function makeMediaSession(): FakeMediaSession {
  const handlers = new Map<string, ActionHandler>();
  return {
    metadata: null,
    playbackState: "none",
    handlers,
    setActionHandler(action, handler) {
      handlers.set(action, handler);
    },
  };
}

function makeStorage(initial?: Record<string, string>): FakeStorage {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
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

function makeTrack(id: number, overrides: Partial<Track> = {}): Track {
  return {
    id,
    slug: `track-${id}`,
    show: `Шоу ${id}`,
    title: `Выпуск ${id}`,
    audioUrl: `https://example.test/${id}.mp3`,
    pageUrl: `https://example.test/${id}`,
    durationSeconds: id * 100,
    cover: `https://example.test/${id}.webp`,
    ...overrides,
  };
}

const first = makeTrack(1);
const second = makeTrack(2);

let audios: FakeAudio[] = [];
let storage: FakeStorage;
let mediaSession: FakeMediaSession;
let pagehide: EventListener[] = [];

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  audios = [];
  storage = makeStorage();
  mediaSession = makeMediaSession();
  pagehide = [];
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("HTMLMediaElement", { HAVE_FUTURE_DATA: 3 });
  vi.stubGlobal("MediaMetadata", FakeMediaMetadata);
  vi.stubGlobal("navigator", { mediaSession });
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

function seedPosition(id: number, at: number): void {
  const saved = readSaved();
  saved.positions[String(id)] = { at, savedAt: 1000 };
  storage.setItem(PLAYER_KEY, JSON.stringify(saved));
}

function startPlaying(audio: FakeAudio): void {
  audio.readyState = 4;
  audio.dispatchEvent(new Event("playing"));
}

function firePageHide(): void {
  for (const listener of pagehide) listener(new Event("pagehide"));
}

test("конец записи и таймаут следующей сохраняют её закладку", async () => {
  seedPosition(2, 1200);
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  audio.dispatchEvent(new Event("ended"));
  expect(getState().index).toBe(1);
  expect(getState().status).toBe("loading");
  expect(getState().position).toBe(0);

  vi.advanceTimersByTime(20_000);
  expect(getState().status).toBe("failed");
  expect(readSaved().positions["2"]).toEqual({ at: 1200, savedAt: 1000 });
});

test("ошибка загрузки следующей записи сохраняет её закладку", async () => {
  seedPosition(2, 1200);
  const { getState, next, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  next();
  expect(getState().index).toBe(1);
  expect(getState().status).toBe("loading");

  audio.error = { code: 4, message: "bad source" } as MediaError;
  audio.dispatchEvent(new Event("error"));
  expect(getState().status).toBe("failed");
  expect(readSaved().positions["2"]).toEqual({ at: 1200, savedAt: 1000 });
});

test("закрытие плеера до начала следующей записи сохраняет её закладку", async () => {
  seedPosition(2, 1200);
  const { close, getState, next, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  next();
  expect(getState().index).toBe(1);
  expect(getState().status).toBe("loading");

  close();
  expect(getState().status).toBe("off");
  expect(readSaved().positions["2"]).toEqual({ at: 1200, savedAt: 1000 });
});

test("уход со страницы до начала следующей записи сохраняет её закладку", async () => {
  seedPosition(2, 1200);
  const { getState, next, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  next();
  expect(getState().index).toBe(1);
  expect(getState().status).toBe("loading");

  firePageHide();
  expect(getState().status).toBe("loading");
  expect(readSaved().positions["2"]).toEqual({ at: 1200, savedAt: 1000 });
});

test("пауза и закрытие во время загрузки следующей записи сохраняют её закладку", async () => {
  seedPosition(2, 1200);
  const { close, getState, next, pause, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  next();
  pause();
  expect(getState().status).toBe("paused");
  expect(getState().position).toBe(0);

  close();
  expect(readSaved().positions["2"]).toEqual({ at: 1200, savedAt: 1000 });
});

test("перемотка во время загрузки сохраняет настоящую позицию", async () => {
  seedPosition(2, 1200);
  const { close, getState, next, seek, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  next();
  seek(150);
  expect(getState().status).toBe("loading");
  expect(getState().position).toBe(150);

  close();
  expect(readSaved().positions["2"]?.at).toBe(150);
});

test("перезапуск играющей записи с начала стирает её закладку", async () => {
  seedPosition(1, 50);
  const { close, getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  expect(getState().position).toBe(50);

  mediaSession.handlers.get("previoustrack")?.({ action: "previoustrack" });
  expect(getState().position).toBe(0);
  expect(getState().status).toBe("playing");

  close();
  expect(readSaved().positions["1"]).toBeUndefined();
});

test("доигранная запись стирает её закладку", async () => {
  seedPosition(1, 50);
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  audio.dispatchEvent(new Event("ended"));
  expect(getState().status).toBe("ended");
  expect(readSaved().positions["1"]).toBeUndefined();
});
