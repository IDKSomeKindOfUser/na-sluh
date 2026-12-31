import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Track } from "@/player/state";

interface Call {
  method: string;
  args: unknown[];
}

interface FakeYtEvents {
  onReady: () => void;
  onStateChange: (event: { data?: number }) => void;
  onError: (event: { data?: number }) => void;
  onAutoplayBlocked: () => void;
}

interface FakeYtOptions {
  videoId: string;
  host: string;
  width: string;
  height: string;
  playerVars: Record<string, unknown>;
  events: FakeYtEvents;
}

/** Like the real IFrame player: its methods exist only after onReady. */
class FakeYtPlayer {
  static instances: FakeYtPlayer[] = [];
  calls: Call[] = [];
  options: FakeYtOptions;
  duration = 5400;

  constructor(_box: unknown, options: FakeYtOptions) {
    this.options = options;
    FakeYtPlayer.instances.push(this);
  }

  becomeReady(): void {
    const target = this as unknown as Record<string, unknown>;
    target.playVideo = () => {
      this.calls.push({ method: "playVideo", args: [] });
    };
    target.pauseVideo = () => {
      this.calls.push({ method: "pauseVideo", args: [] });
    };
    target.seekTo = (seconds: number, ahead: boolean) => {
      this.calls.push({ method: "seekTo", args: [seconds, ahead] });
    };
    target.getCurrentTime = () => {
      this.calls.push({ method: "getCurrentTime", args: [] });
      return 0;
    };
    target.getDuration = () => {
      this.calls.push({ method: "getDuration", args: [] });
      return this.duration;
    };
    target.setPlaybackRate = (rate: number) => {
      this.calls.push({ method: "setPlaybackRate", args: [rate] });
    };
    target.destroy = () => {
      this.calls.push({ method: "destroy", args: [] });
    };
    this.options.events.onReady();
  }

  called(method: string): Call[] {
    return this.calls.filter((call) => call.method === method);
  }
}

class FakeScript {
  src = "";
  onerror: (() => void) | null = null;
  removed = 0;

  remove(): void {
    this.removed += 1;
  }
}

class FakeBox {
  children: FakeBox[] = [];
  removed = 0;

  appendChild(child: FakeBox): FakeBox {
    this.children.push(child);
    return child;
  }

  remove(): void {
    this.removed += 1;
  }
}

interface FakeWindow {
  localStorage: unknown;
  addEventListener(type: string, listener: unknown): void;
  YT?: { Player: typeof FakeYtPlayer };
  onYouTubeIframeAPIReady?: () => void;
}

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem(key: string): string | null {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
  };
}

function videoTrack(id = 1): Track {
  return {
    id,
    slug: `video-${id}`,
    show: "Канал",
    title: "Видео",
    audioUrl: "https://example.test/audio.mp3",
    pageUrl: "https://www.youtube.com/watch?v=e2eVideo001",
    durationSeconds: 5400,
    videoId: "e2eVideo001",
  };
}

let storage: ReturnType<typeof memoryStorage>;
let scripts: FakeScript[];
let win: FakeWindow;
let host: FakeBox;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  FakeYtPlayer.instances = [];
  storage = memoryStorage();
  scripts = [];
  host = new FakeBox();
  win = {
    localStorage: storage,
    addEventListener() {
      // The player listens for pagehide only.
    },
  };
  const head = {
    appendChild(node: unknown) {
      return node;
    },
  };
  const doc = {
    head,
    createElement(tag: string) {
      if (tag === "script") {
        const script = new FakeScript();
        scripts.push(script);
        return script;
      }
      return new FakeBox();
    },
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("location", { origin: "https://example.test" });
  vi.stubGlobal("navigator", {});
});

afterEach(() => {
  FakeYtPlayer.instances = [];
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openVideo(savedPosition?: number) {
  if (savedPosition !== undefined) {
    storage.setItem(
      "na-sluh:player:v1",
      JSON.stringify({ speed: 1, positions: { "1": { at: savedPosition, savedAt: 1000 } } }),
    );
  }
  const player = await import("@/player/player");
  const video = await import("@/player/video");
  video.setVideoHost(host as unknown as HTMLElement);
  player.toggleTrack([videoTrack()], 0);
  return { player, video };
}

function loadYtApi(): FakeYtPlayer {
  win.YT = { Player: FakeYtPlayer };
  win.onYouTubeIframeAPIReady?.();
  const instance = FakeYtPlayer.instances[0];
  if (instance === undefined) throw new Error("Плеер не создан");
  return instance;
}

test("пауза до onReady не перематывает и не запускает, а resume ищет с места и запускает", async () => {
  const { player } = await openVideo(42);
  const fake = loadYtApi();
  expect(player.getState().status).toBe("loading");

  player.pause();
  expect(player.getState().status).toBe("paused");
  expect(fake.calls).toEqual([]);

  fake.becomeReady();
  expect(fake.called("seekTo")).toEqual([]);
  expect(fake.called("playVideo")).toEqual([]);
  expect(fake.called("setPlaybackRate").at(-1)?.args).toEqual([1]);
  expect(player.getState().status).toBe("paused");

  const before = fake.calls.length;
  player.resume();
  expect(fake.calls.slice(before).map((call) => call.method)).toEqual(["seekTo", "playVideo"]);
  expect(fake.called("seekTo").at(-1)?.args).toEqual([42, true]);
});

test("пауза, перемотка и скорость до onReady не бросают ошибку и не трогают плеер", async () => {
  const { player } = await openVideo();
  const fake = loadYtApi();

  expect(() => player.pause()).not.toThrow();
  expect(() => player.seek(15)).not.toThrow();
  expect(() => player.setSpeed(1.5)).not.toThrow();
  expect(player.getState().status).toBe("paused");
  expect(player.getState().position).toBe(15);
  expect(player.getState().speed).toBe(1.5);
  expect(fake.calls).toEqual([]);

  fake.becomeReady();
  expect(fake.called("seekTo")).toEqual([]);
  expect(fake.called("playVideo")).toEqual([]);
  expect(fake.called("setPlaybackRate").at(-1)?.args).toEqual([1.5]);
});

test("скрипт API не загрузился: пауза и resume переводят в loading, через 20 секунд — failed", async () => {
  const { player } = await openVideo();
  expect(scripts).toHaveLength(1);
  expect(player.getState().status).toBe("loading");

  player.pause();
  expect(player.getState().status).toBe("paused");

  player.resume();
  expect(player.getState().status).toBe("loading");
  vi.advanceTimersByTime(19_999);
  expect(player.getState().status).toBe("loading");
  vi.advanceTimersByTime(1);
  expect(player.getState().status).toBe("failed");
});

test("заблокированный localStorage не роняет player, store и resumePoint", async () => {
  const blocked = {
    get localStorage(): Storage {
      throw new Error("storage blocked");
    },
    addEventListener() {
      // The player listens for pagehide only.
    },
  };
  vi.stubGlobal("window", blocked);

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

  expect(() => toggleTrack([videoTrack()], 0)).not.toThrow();
  expect(getState().status).toBe("loading");
});
