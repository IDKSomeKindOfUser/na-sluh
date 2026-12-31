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

function makeMediaSession(
  options: { throwFor?: string; throwing?: boolean } = {},
): FakeMediaSession {
  const handlers = new Map<string, ActionHandler>();
  return {
    metadata: null,
    playbackState: "none",
    handlers,
    setActionHandler(action, handler) {
      if (options.throwing === true || options.throwFor === action) {
        throw new Error(`unsupported action ${action}`);
      }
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

function startPlaying(audio: FakeAudio): void {
  audio.readyState = 4;
  audio.dispatchEvent(new Event("playing"));
}

test("новая запись получает адрес и запуск сразу, затем событие playing переводит в игру", async () => {
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  expect(audio.src).toBe(first.audioUrl);
  expect(audio.playCalls).toBe(1);
  expect(audio.plays[0]?.src).toBe(first.audioUrl);
  expect(getState().status).toBe("loading");
  expect(getState().position).toBe(0);

  audio.dispatchEvent(new Event("playing"));
  expect(getState().status).toBe("playing");
});

test("повторный выбор текущей записи ставит на паузу и продолжает без нового адреса", async () => {
  const { getState, toggleTrack } = await import("@/player/player");
  const queue = [first, second];

  toggleTrack(queue, 0);
  const audio = onlyAudio();
  startPlaying(audio);

  toggleTrack(queue, 0);
  expect(getState().status).toBe("paused");
  expect(audio.pauseCalls).toBeGreaterThan(0);
  expect(audio.playCalls).toBe(1);

  toggleTrack(queue, 0);
  expect(audio.playCalls).toBe(2);
  expect(audio.srcSets).toBe(1);
  expect(audio.src).toBe(first.audioUrl);

  audio.dispatchEvent(new Event("playing"));
  expect(getState().status).toBe("playing");
});

test("открытие записи берёт сохранённые позицию и скорость", async () => {
  storage.setItem(
    PLAYER_KEY,
    JSON.stringify({ speed: 1.5, positions: { "1": { at: 42, savedAt: 1000 } } }),
  );
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  expect(getState().position).toBe(42);
  expect(getState().speed).toBe(1.5);
  expect(audio.currentTime).toBe(42);
  expect(audio.playbackRate).toBe(1.5);
  expect(audio.defaultPlaybackRate).toBe(1.5);
});

test("переход на другую запись сохраняет позицию первой и не ломается от её поздних событий", async () => {
  const { getState, toggleTrack } = await import("@/player/player");
  const queue = [first, second];

  toggleTrack(queue, 0);
  const audio = onlyAudio();
  startPlaying(audio);
  audio.currentTime = 50;
  audio.dispatchEvent(new Event("timeupdate"));
  expect(getState().position).toBe(50);

  toggleTrack(queue, 1);
  expect(getState().index).toBe(1);
  expect(getState().status).toBe("loading");
  expect(getState().position).toBe(0);
  expect(audio.src).toBe(second.audioUrl);
  expect(audio.srcSets).toBe(2);
  expect(readSaved().positions["1"]?.at).toBe(50);

  audio.dispatchEvent(new Event("playing"));
  expect(getState().status).toBe("playing");

  // The element is already playing the new source, so a late pause means nothing.
  audio.dispatchEvent(new Event("pause"));
  expect(getState().status).toBe("playing");

  // A late progress report from the old source arrives while the new one is seeking.
  audio.seeking = true;
  audio.currentTime = 50;
  audio.dispatchEvent(new Event("timeupdate"));
  audio.seeking = false;
  expect(getState().position).toBe(0);
  expect(getState().index).toBe(1);
});

test("молчание двадцать секунд переводит запись в ошибку", async () => {
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  vi.advanceTimersByTime(19_999);
  expect(getState().status).toBe("loading");

  vi.advanceTimersByTime(1);
  expect(getState().status).toBe("failed");
  expect(audio.pauseCalls).toBeGreaterThan(0);
});

test("событие error с ошибкой элемента переводит в ошибку, а без неё игнорируется", async () => {
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  audio.error = null;
  audio.dispatchEvent(new Event("error"));
  expect(getState().status).toBe("loading");

  audio.error = { code: 4, message: "bad source" } as MediaError;
  audio.dispatchEvent(new Event("error"));
  expect(getState().status).toBe("failed");
});

test("повторная попытка снова грузит тот же адрес с той же позиции", async () => {
  storage.setItem(
    PLAYER_KEY,
    JSON.stringify({ speed: 1, positions: { "1": { at: 42, savedAt: 1000 } } }),
  );
  const { getState, retry, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  vi.advanceTimersByTime(20_000);
  expect(getState().status).toBe("failed");
  expect(getState().position).toBe(42);

  retry();
  expect(getState().status).toBe("loading");
  expect(audio.src).toBe(first.audioUrl);
  expect(audio.srcSets).toBe(2);
  expect(audio.currentTime).toBe(42);
  expect(audio.playCalls).toBe(2);
  expect(audio.plays[1]?.src).toBe(first.audioUrl);
});

test("пауза во время загрузки отменяет ожидание двадцати секунд", async () => {
  const { getState, pause, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  vi.advanceTimersByTime(10_000);
  pause();
  expect(getState().status).toBe("paused");

  vi.advanceTimersByTime(60_000);
  expect(getState().status).toBe("paused");
  expect(audio.pauseCalls).toBeGreaterThan(0);
});

test("отказ play() с NotAllowedError переводит в паузу", async () => {
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  const call = audio.plays[0];
  expect(call).toBeDefined();
  call?.reject(new DOMException("blocked", "NotAllowedError"));
  await Promise.resolve();
  await Promise.resolve();
  expect(getState().status).toBe("paused");
});

test("отказ play() с AbortError не меняет состояние", async () => {
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  const call = audio.plays[0];
  expect(call).toBeDefined();
  call?.reject(new DOMException("aborted", "AbortError"));
  await Promise.resolve();
  await Promise.resolve();
  expect(getState().status).toBe("loading");
  expect(getState().position).toBe(0);
});

test("ended включает следующую запись очереди", async () => {
  const { getState, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  audio.currentTime = 50;
  audio.dispatchEvent(new Event("timeupdate"));

  audio.dispatchEvent(new Event("ended"));
  expect(getState().index).toBe(1);
  expect(getState().status).toBe("loading");
  expect(getState().position).toBe(0);
  expect(getState().duration).toBe(second.durationSeconds);
  expect(audio.src).toBe(second.audioUrl);
  expect(audio.currentTime).toBe(0);
  expect(audio.playCalls).toBe(2);
});

test("ended на последней записи сохраняет ноль и продолжение идёт с начала", async () => {
  const { getState, resume, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  audio.currentTime = 50;
  audio.dispatchEvent(new Event("timeupdate"));

  audio.dispatchEvent(new Event("ended"));
  expect(getState().status).toBe("ended");
  expect(readSaved().positions["1"]).toBeUndefined();
  expect(audio.playCalls).toBe(1);

  resume();
  expect(audio.currentTime).toBe(0);
  expect(audio.playCalls).toBe(2);
  expect(getState().position).toBe(0);

  audio.dispatchEvent(new Event("playing"));
  expect(getState().status).toBe("playing");
});

test("таймер сна считает только игру, усыпляет с паузой и продолжается с того же места", async () => {
  const { getState, pause, resume, setSleep, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  setSleep(15);
  expect(getState().sleepLeft).toBe(900);

  vi.advanceTimersByTime(120_000);
  audio.currentTime = 20;
  audio.dispatchEvent(new Event("timeupdate"));
  expect(getState().sleepLeft).toBe(780);

  pause();
  const pausesBefore = audio.pauseCalls;
  vi.advanceTimersByTime(300_000);
  audio.currentTime = 25;
  audio.dispatchEvent(new Event("timeupdate"));
  expect(getState().sleepLeft).toBe(780);
  expect(getState().position).toBe(25);

  resume();
  audio.dispatchEvent(new Event("playing"));
  vi.advanceTimersByTime(780_000);
  audio.currentTime = 30;
  audio.dispatchEvent(new Event("timeupdate"));
  expect(getState().status).toBe("paused");
  expect(getState().asleep).toBe(true);
  expect(getState().sleep).toBe("off");
  expect(getState().sleepLeft).toBeNull();
  expect(getState().position).toBe(30);
  expect(audio.pauseCalls).toBeGreaterThan(pausesBefore);

  resume();
  expect(audio.playCalls).toBe(3);
  expect(audio.currentTime).toBe(30);
  audio.dispatchEvent(new Event("playing"));
  expect(getState().status).toBe("playing");
  expect(getState().asleep).toBe(false);
});

test("таймер end в конце записи ставит на паузу и не включает следующую", async () => {
  const { getState, setSleep, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  setSleep("end");
  const pausesBefore = audio.pauseCalls;

  audio.dispatchEvent(new Event("ended"));
  expect(getState().status).toBe("paused");
  expect(getState().asleep).toBe(true);
  expect(getState().sleep).toBe("off");
  expect(getState().index).toBe(0);
  expect(getState().position).toBe(100);
  expect(audio.playCalls).toBe(1);
  expect(audio.src).toBe(first.audioUrl);
  expect(audio.pauseCalls).toBeGreaterThan(pausesBefore);
});

test("close сохраняет позицию и скорость, убирает адрес и игнорирует поздние события", async () => {
  const { close, getState, setSpeed, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  startPlaying(audio);
  audio.currentTime = 40;
  audio.dispatchEvent(new Event("timeupdate"));
  setSpeed(1.5);

  close();
  expect(getState().status).toBe("off");
  expect(getState().speed).toBe(1.5);
  expect(getState().queue).toEqual([]);
  expect(getState().position).toBe(0);
  expect(readSaved().speed).toBe(1.5);
  expect(readSaved().positions["1"]?.at).toBe(40);
  expect(audio.removed).toContain("src");
  expect(audio.src).toBe("");
  expect(audio.loadCalls).toBe(1);
  expect(audio.paused).toBe(true);
  expect(mediaSession.metadata).toBeNull();
  expect(mediaSession.playbackState).toBe("none");

  const plays = audio.playCalls;
  audio.dispatchEvent(new Event("playing"));
  audio.dispatchEvent(new Event("timeupdate"));
  audio.dispatchEvent(new Event("pause"));
  audio.dispatchEvent(new Event("ended"));
  audio.error = { code: 4, message: "bad source" } as MediaError;
  audio.dispatchEvent(new Event("error"));
  expect(getState().status).toBe("off");
  expect(audio.playCalls).toBe(plays);
});

test("seek и skip ограничивают позицию и ставят её звуку, setSpeed меняет скорость и сохраняет её", async () => {
  const { getState, seek, setSpeed, skip, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  startPlaying(audio);

  seek(-20);
  expect(getState().position).toBe(0);
  expect(audio.currentTime).toBe(0);
  seek(250);
  expect(getState().position).toBe(100);
  expect(audio.currentTime).toBe(100);

  seek(40);
  skip(20);
  expect(getState().position).toBe(60);
  expect(audio.currentTime).toBe(60);
  skip(500);
  expect(getState().position).toBe(100);
  expect(audio.currentTime).toBe(100);
  skip(-500);
  expect(getState().position).toBe(0);
  expect(audio.currentTime).toBe(0);

  setSpeed(1.5);
  expect(getState().speed).toBe(1.5);
  expect(audio.playbackRate).toBe(1.5);
  expect(readSaved().speed).toBe(1.5);
  setSpeed(0.75);
  expect(getState().speed).toBe(0.75);
  expect(audio.playbackRate).toBe(0.75);
  expect(readSaved().speed).toBe(0.75);
});

test("экран блокировки получает метаданные, состояние и кнопки", async () => {
  const { close, getState, pause, toggleTrack } = await import("@/player/player");

  toggleTrack([first], 0);
  const audio = onlyAudio();
  expect(mediaSession.metadata?.title).toBe(first.title);
  expect(mediaSession.metadata?.artist).toBe(first.show);
  expect(mediaSession.metadata?.artwork).toEqual([{ src: first.cover }]);
  expect(mediaSession.playbackState).toBe("paused");
  expect([...mediaSession.handlers.keys()].sort()).toEqual(
    ["nexttrack", "pause", "play", "previoustrack", "seekbackward", "seekforward", "seekto"].sort(),
  );

  startPlaying(audio);
  expect(mediaSession.playbackState).toBe("playing");
  pause();
  expect(getState().status).toBe("paused");
  expect(mediaSession.playbackState).toBe("paused");

  const plays = audio.playCalls;
  mediaSession.handlers.get("play")?.({ action: "play" });
  expect(audio.playCalls).toBe(plays + 1);

  close();
  expect(mediaSession.playbackState).toBe("none");
  expect(mediaSession.metadata).toBeNull();
});

test("без mediaSession плеер работает без ошибок", async () => {
  vi.stubGlobal("navigator", {});
  const { close, getState, toggleTrack } = await import("@/player/player");

  expect(() => toggleTrack([first], 0)).not.toThrow();
  const audio = onlyAudio();
  expect(getState().status).toBe("loading");
  expect(audio.playCalls).toBe(1);

  startPlaying(audio);
  expect(getState().status).toBe("playing");
  close();
  expect(getState().status).toBe("off");
});

test("ошибка setActionHandler не мешает открыть запись", async () => {
  const throwing = makeMediaSession({ throwFor: "seekto" });
  vi.stubGlobal("navigator", { mediaSession: throwing });
  const { getState, toggleTrack } = await import("@/player/player");

  expect(() => toggleTrack([first], 0)).not.toThrow();
  expect(getState().status).toBe("loading");
  expect(throwing.metadata?.title).toBe(first.title);
  expect(throwing.playbackState).toBe("paused");
  expect(throwing.handlers.has("play")).toBe(true);
  expect(throwing.handlers.has("nexttrack")).toBe(true);
  expect(throwing.handlers.has("seekto")).toBe(false);
});

test("localStorage с ошибкой не ломает воспроизведение", async () => {
  const broken = {
    getItem(): string | null {
      throw new Error("storage blocked");
    },
    setItem(): void {
      throw new Error("storage blocked");
    },
  };
  vi.stubGlobal("window", {
    localStorage: broken,
    addEventListener() {},
  });
  const { close, getState, pause, setSpeed, toggleTrack } = await import("@/player/player");

  expect(() => toggleTrack([first], 0)).not.toThrow();
  const audio = onlyAudio();
  expect(audio.src).toBe(first.audioUrl);
  expect(audio.playCalls).toBe(1);
  expect(getState().status).toBe("loading");

  expect(() => setSpeed(1.5)).not.toThrow();
  expect(getState().speed).toBe(1.5);
  expect(audio.playbackRate).toBe(1.5);

  audio.dispatchEvent(new Event("playing"));
  expect(getState().status).toBe("playing");

  expect(() => pause()).not.toThrow();
  expect(getState().status).toBe("paused");

  expect(() => close()).not.toThrow();
  expect(getState().status).toBe("off");
});

test("после таймера в конце запуск будит плеер раньше перемотки в начало", async () => {
  const { getState, resume, setSleep, subscribe, toggleTrack } = await import("@/player/player");

  toggleTrack([first, second], 0);
  startPlaying(onlyAudio());
  setSleep("end");
  onlyAudio().dispatchEvent(new Event("ended"));
  const seen: string[] = [];
  subscribe(() => seen.push(`${getState().asleep} ${getState().position}`));

  resume();

  expect(seen).not.toContain("true 0");
  expect(getState().asleep).toBe(false);
});
