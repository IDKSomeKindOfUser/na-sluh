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

  emitState(data: number): void {
    this.options.events.onStateChange({ data });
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

function videoTrack(): Track {
  return {
    id: 1,
    slug: "video-1",
    show: "Канал",
    title: "Видео",
    audioUrl: "https://example.test/audio.mp3",
    pageUrl: "https://www.youtube.com/watch?v=e2eVideo001",
    durationSeconds: 5400,
    videoId: "e2eVideo001",
  };
}

let win: FakeWindow;
let host: FakeBox;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  FakeYtPlayer.instances = [];
  host = new FakeBox();
  win = {
    localStorage: memoryStorage(),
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
      if (tag === "script") return new FakeScript();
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

async function openPausedVideo() {
  const player = await import("@/player/player");
  const video = await import("@/player/video");
  video.setVideoHost(host as unknown as HTMLElement);
  player.toggleTrack([videoTrack()], 0);
  expect(player.getState().status).toBe("loading");

  win.YT = { Player: FakeYtPlayer };
  win.onYouTubeIframeAPIReady?.();
  const fake = FakeYtPlayer.instances[0];
  if (fake === undefined) throw new Error("Плеер не создан");

  player.pause();
  fake.becomeReady();
  expect(player.getState().status).toBe("paused");
  return { player, fake };
}

test("принятый playVideo без playing через 2 секунды даёт loading, затем failed", async () => {
  const { player, fake } = await openPausedVideo();

  player.resume();
  expect(fake.called("playVideo")).toHaveLength(1);
  fake.emitState(3);

  vi.advanceTimersByTime(2000);
  expect(player.getState().status).toBe("loading");
  vi.advanceTimersByTime(20_000);
  expect(player.getState().status).toBe("failed");
});

test("быстрый playing переводит paused в playing без loading", async () => {
  const { player, fake } = await openPausedVideo();
  const seen: string[] = [];
  const unsubscribe = player.subscribe(() => {
    seen.push(player.getState().status);
  });

  player.resume();
  vi.advanceTimersByTime(1000);
  fake.emitState(1);

  expect(player.getState().status).toBe("playing");
  expect(seen).not.toContain("loading");
  vi.advanceTimersByTime(30_000);
  expect(player.getState().status).toBe("playing");
  unsubscribe();
});
