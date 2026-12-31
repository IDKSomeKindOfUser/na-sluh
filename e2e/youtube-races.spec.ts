import { expect, type Locator, type Page, test } from "@playwright/test";

const VIDEO_BOOK = "/item/piknik-na-obochine";
const IFRAME_API_URL = "https://www.youtube.com/iframe_api";

interface FakeConfig {
  errorCode: number | null;
  autoplayBlocked: boolean;
  duration: number;
  readyDelay: number;
}

interface FakePlayerRecord {
  index: number;
  videoId: string | null;
  host: string | null;
  width: string | null;
  height: string | null;
  playerVars: Record<string, unknown> | null;
  elementClass: string;
  destroyed: boolean;
  state: number;
  ready: boolean;
}

interface FakeCall {
  player: number;
  method: string;
  args: unknown[];
}

interface FakeYtState {
  players: FakePlayerRecord[];
  calls: FakeCall[];
  config: FakeConfig;
}

const FAKE_YT_API = `
(() => {
  const defaults = { errorCode: null, autoplayBlocked: false, duration: 5400, readyDelay: 30 };
  const config = Object.assign({}, defaults, window.__ytConfig || {});
  window.__ytConfig = config;
  const state = {
    players: [],
    calls: [],
    config: config,
  };
  window.__yt = state;
  let last = null;
  state.fail = function (code) {
    if (last !== null) last.fail(code);
  };
  state.end = function () {
    if (last !== null) last.end();
  };
  state.blockAutoplay = function () {
    config.autoplayBlocked = true;
    if (last !== null) last.blockAutoplay();
  };
  function Player(element, options) {
    const node = typeof element === "string" ? document.getElementById(element) : element;
    if (!(node instanceof HTMLElement)) throw new Error("YT.Player needs an element");
    const opts = options || {};
    const events = opts.events || {};
    const record = {
      index: state.players.length,
      videoId: typeof opts.videoId === "string" ? opts.videoId : null,
      host: typeof opts.host === "string" ? opts.host : null,
      width: opts.width === undefined || opts.width === null ? null : String(opts.width),
      height: opts.height === undefined || opts.height === null ? null : String(opts.height),
      playerVars: opts.playerVars === undefined || opts.playerVars === null
        ? null
        : JSON.parse(JSON.stringify(opts.playerVars)),
      elementClass: typeof node.className === "string" ? node.className : "",
      destroyed: false,
      state: -1,
      ready: false,
    };
    state.players.push(record);
    const frame = document.createElement("div");
    frame.className = "fake-yt";
    frame.style.display = "block";
    frame.style.width = "100%";
    frame.style.height = "100%";
    frame.style.background = "#101010";
    node.replaceWith(frame);
    const duration = Number(config.duration) > 0 ? Number(config.duration) : 5400;
    let time = 0;
    let since = null;
    let rate = 1;
    let playing = false;
    let destroyed = false;
    let readySent = false;
    let blockedOnce = false;
    let ytState = -1;
    const now = () => performance.now();
    const currentTime = () => {
      if (!playing || since === null) return time;
      const next = time + ((now() - since) / 1000) * rate;
      return Math.min(duration, Math.max(0, next));
    };
    const freeze = () => {
      if (playing && since !== null) time = currentTime();
      since = null;
    };
    const setState = (next) => {
      ytState = next;
      record.state = next;
    };
    const call = (name, args, run) => {
      state.calls.push({
        player: record.index,
        method: name,
        args: args.map((value) => (value === undefined ? null : value)),
      });
      return run();
    };
    const emit = (name, payload) => {
      const handler = events[name];
      if (typeof handler !== "function") return;
      setTimeout(() => {
        if (destroyed) return;
        const event = Object.assign({ target: api }, payload || {});
        handler(event);
      }, 0);
    };
    const api = {
      getCurrentTime() {
        return call("getCurrentTime", [], currentTime);
      },
      getDuration() {
        return call("getDuration", [], () => (readySent ? duration : 0));
      },
      getPlayerState() {
        return call("getPlayerState", [], () => ytState);
      },
      playVideo() {
        return call("playVideo", [], () => {
          if (destroyed) return;
          if (config.errorCode !== null && config.errorCode !== undefined) return;
          if (config.autoplayBlocked && !blockedOnce) {
            blockedOnce = true;
            emit("onAutoplayBlocked", {});
            return;
          }
          if (playing) return;
          playing = true;
          since = now();
          setState(1);
          emit("onStateChange", { data: 1 });
        });
      },
      pauseVideo() {
        return call("pauseVideo", [], () => {
          if (destroyed) return;
          if (!playing) return;
          freeze();
          playing = false;
          setState(2);
          emit("onStateChange", { data: 2 });
        });
      },
      seekTo(seconds, allowSeekAhead) {
        return call("seekTo", [seconds, allowSeekAhead], () => {
          if (destroyed) return;
          const next = Number(seconds);
          if (!Number.isFinite(next)) return;
          time = Math.max(0, Math.min(duration, next));
          since = playing ? now() : null;
        });
      },
      setPlaybackRate(value) {
        return call("setPlaybackRate", [value], () => {
          if (destroyed) return;
          const next = Number(value);
          if (!Number.isFinite(next) || next <= 0) return;
          if (playing) {
            freeze();
            rate = next;
            since = now();
          } else {
            rate = next;
          }
        });
      },
      destroy() {
        return call("destroy", [], () => {
          if (destroyed) return;
          freeze();
          playing = false;
          destroyed = true;
          record.destroyed = true;
          record.state = -1;
          frame.remove();
        });
      },
    };
    setTimeout(() => {
      if (destroyed) return;
      readySent = true;
      record.ready = true;
      emit("onReady", {});
      const errorCode = config.errorCode;
      if (errorCode !== null && errorCode !== undefined) {
        setTimeout(() => {
          if (!destroyed) emit("onError", { data: Number(errorCode) });
        }, 0);
      }
    }, Number(config.readyDelay) >= 0 ? Number(config.readyDelay) : 30);
    last = {
      fail(code) {
        if (!destroyed) emit("onError", { data: code });
      },
      end() {
        if (destroyed) return;
        freeze();
        playing = false;
        time = duration;
        setState(0);
        emit("onStateChange", { data: 0 });
      },
      blockAutoplay() {
        blockedOnce = false;
      },
    };
    return api;
  }
  window.YT = {
    Player: Player,
    loaded: 1,
    PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
  };
  let notified = false;
  const notify = () => {
    if (notified) return true;
    if (typeof window.onYouTubeIframeAPIReady !== "function") return false;
    notified = true;
    window.onYouTubeIframeAPIReady();
    return true;
  };
  if (!notify()) {
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (notify() || tries > 100) clearInterval(timer);
    }, 10);
  }
})();
`;

async function installYoutube(page: Page): Promise<string[]> {
  const requests: string[] = [];
  await page.route(
    (url) => /youtube/i.test(url.href),
    async (route) => {
      const address = route.request().url();
      requests.push(address);
      if (address === IFRAME_API_URL) {
        await route.fulfill({
          status: 200,
          contentType: "application/javascript; charset=utf-8",
          body: FAKE_YT_API,
        });
        return;
      }
      await route.abort();
    },
  );
  return requests;
}

async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const nodes = document.querySelectorAll("main, main *");
      for (const node of nodes) {
        if (
          Object.keys(node).some(
            (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactContainer$"),
          )
        ) {
          return true;
        }
      }
      return false;
    },
    undefined,
    { timeout: 5000 },
  );
}

function videoDeck(page: Page): Locator {
  return page.getByRole("region", { name: "Плеер YouTube", exact: true });
}

function bookSection(page: Page): Locator {
  return page.getByRole("region", { name: "Слушать здесь", exact: true });
}

function bookButton(page: Page): Locator {
  return bookSection(page).locator("button.book-go");
}

async function ytPlayers(page: Page): Promise<FakePlayerRecord[]> {
  return page.evaluate(() => {
    const state = (window as unknown as { __yt?: FakeYtState }).__yt;
    return state === undefined ? [] : state.players;
  });
}

async function callCount(page: Page, method: string): Promise<number> {
  return page.evaluate((name) => {
    const state = (window as unknown as { __yt?: FakeYtState }).__yt;
    return (state?.calls ?? []).filter((call) => call.method === name).length;
  }, method);
}

async function ytPlayerState(page: Page, index = 0): Promise<number | null> {
  return page.evaluate((position) => {
    const state = (window as unknown as { __yt?: FakeYtState }).__yt;
    return state?.players[position]?.state ?? null;
  }, index);
}

async function setYtConfig(page: Page, config: Partial<FakeConfig>): Promise<void> {
  await page.evaluate((next) => {
    const w = window as unknown as {
      __yt?: FakeYtState;
      __ytConfig?: Partial<FakeConfig>;
    };
    if (w.__yt !== undefined) {
      Object.assign(w.__yt.config, next);
    } else {
      w.__ytConfig = { ...(w.__ytConfig ?? {}), ...next };
    }
  }, config);
}

async function waitForPlayer(page: Page, count: number): Promise<void> {
  await expect.poll(async () => (await ytPlayers(page)).length, { timeout: 5000 }).toBe(count);
}

async function waitForPlaying(page: Page, index = 0): Promise<void> {
  await expect.poll(async () => ytPlayerState(page, index), { timeout: 5000 }).toBe(1);
}

async function openVideoBook(page: Page): Promise<void> {
  await page.goto(VIDEO_BOOK);
  await waitForHydration(page);
  await expect(bookButton(page)).toBeVisible();
}

async function clickBookButton(page: Page): Promise<void> {
  const button = bookButton(page);
  await expect(button).toBeVisible();
  await button.evaluate((node) => {
    node.scrollIntoView({ block: "center" });
  });
  await button.click();
}

async function startVideo(page: Page): Promise<void> {
  await clickBookButton(page);
  await expect(videoDeck(page)).toBeVisible();
  await waitForPlayer(page, 1);
  await waitForPlaying(page, 0);
}

async function expectBookLabel(
  page: Page,
  label: "Слушать здесь" | "Пауза" | "Продолжить",
): Promise<void> {
  const button = bookButton(page);
  await expect(button).toContainText(label);
  await expect(button).toHaveAccessibleName(new RegExp(`^${label}`));
}

test("скрытая вкладка во время загрузки плеера не запускает видео и ставит паузу", async ({
  page,
}) => {
  await installYoutube(page);
  await openVideoBook(page);
  await setYtConfig(page, { readyDelay: 2500 });
  await clickBookButton(page);
  await expect(videoDeck(page)).toBeVisible();
  await waitForPlayer(page, 1);
  expect((await ytPlayers(page))[0]?.ready).toBe(false);
  expect(await callCount(page, "playVideo")).toBe(0);

  await page.evaluate(() => {
    const probe = { hidden: false };
    (window as unknown as { __visibilityProbe?: { hidden: boolean } }).__visibilityProbe = probe;
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (probe.hidden ? "hidden" : "visible"),
    });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => probe.hidden,
    });
  });
  await page.evaluate(() => {
    const probe = (window as unknown as { __visibilityProbe: { hidden: boolean } })
      .__visibilityProbe;
    probe.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
  });

  await expect(videoDeck(page)).toHaveAttribute("data-state", "paused");
  await expectBookLabel(page, "Продолжить");

  await expect
    .poll(async () => (await ytPlayers(page))[0]?.ready ?? false, { timeout: 6000 })
    .toBe(true);
  await page.waitForTimeout(250);
  expect(await callCount(page, "playVideo")).toBe(0);
  expect(await ytPlayerState(page, 0)).not.toBe(1);
  await expect(videoDeck(page)).toHaveAttribute("data-state", "paused");
  await expectBookLabel(page, "Продолжить");
});

test("на экране 375x568 развёрнутая шапка не перекрывает видео и кнопки нажимаются", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installYoutube(page);
  await openVideoBook(page);
  await page.evaluate(() => window.localStorage.clear());
  await startVideo(page);

  const deck = videoDeck(page);
  const expand = deck.getByRole("button", { name: "Развернуть плеер", exact: true });
  await expect(expand).toBeVisible();
  await expand.click();
  await expect(deck).toHaveClass(/\bexpanded\b/);

  const geometry = await page.evaluate(() => {
    const deckNode = document.querySelector<HTMLElement>(".video-deck");
    const screen = deckNode?.querySelector<HTMLElement>(".video-screen");
    const close = deckNode?.querySelector<HTMLElement>(".video-close");
    const fold = deckNode?.querySelector<HTMLElement>(".video-fold");
    if (deckNode === null || screen === undefined || close === undefined || fold === undefined) {
      return null;
    }
    if (screen === null || close === null || fold === null) return null;
    const box = (node: HTMLElement) => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    };
    const overlaps = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const hitAtCenter = (node: HTMLElement) => {
      const rect = node.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return top !== null && (top === node || node.contains(top));
    };
    const screenBox = box(screen);
    const closeBox = box(close);
    const foldBox = box(fold);
    return {
      closeOverlapsScreen: overlaps(closeBox, screenBox),
      foldOverlapsScreen: overlaps(foldBox, screenBox),
      closeHit: hitAtCenter(close),
      foldHit: hitAtCenter(fold),
    };
  });

  expect(geometry).not.toBeNull();
  if (geometry === null) throw new Error("Геометрия плеера не найдена");
  expect(geometry.closeOverlapsScreen).toBe(false);
  expect(geometry.foldOverlapsScreen).toBe(false);
  expect(geometry.closeHit).toBe(true);
  expect(geometry.foldHit).toBe(true);
});
