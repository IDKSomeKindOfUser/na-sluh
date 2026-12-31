import { expect, type Locator, type Page, test } from "@playwright/test";

const VIDEO_BOOK = "/item/piknik-na-obochine";
const VIDEO_TITLE = "Пикник на обочине";
const VIDEO_AUTHOR = "Аркадий и Борис Стругацкие";
const VIDEO_ID = "e2eVideo001";
const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;
const IFRAME_API_URL = "https://www.youtube.com/iframe_api";
const AUDIO_ROUTE = "https://example.org/e2e/audio-*.wav";
const PHONE_ONLY = "Phone dock tests only run in the phone project";

/** Two minutes of quiet mono PCM, enough for the LibriVox audio element to play. */
function makeWav(seconds: number): Buffer {
  const rate = 8000;
  const samples = rate * seconds;
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 1200);
    buffer.writeInt16LE(value, 44 + i * 2);
  }
  return buffer;
}

const LONG_WAV = makeWav(120);

async function serveAudio(page: Page): Promise<void> {
  const body = LONG_WAV;
  const total = body.length;
  await page.route(AUDIO_ROUTE, async (route) => {
    const request = route.request();
    const headers: Record<string, string> = {
      "content-type": "audio/wav",
      "accept-ranges": "bytes",
    };
    const range = request.headers().range;
    const match = range === undefined ? null : /^bytes=(\d+)-(\d*)$/.exec(range);
    if (match !== null) {
      const start = Number(match[1]);
      const last = match[2] === "" ? total - 1 : Math.min(Number(match[2]), total - 1);
      if (start > last || start >= total) {
        await route.fulfill({
          status: 416,
          headers: { "content-range": `bytes */${total}` },
          body: "",
        });
        return;
      }
      const chunk = body.subarray(start, last + 1);
      await route.fulfill({
        status: 206,
        headers: {
          ...headers,
          "content-range": `bytes ${start}-${last}/${total}`,
          "content-length": String(chunk.length),
        },
        body: chunk,
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...headers, "content-length": String(total) },
      body,
    });
  });
}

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

function audioDeck(page: Page): Locator {
  return page.getByRole("region", { name: "Плеер", exact: true });
}

function bookSection(page: Page): Locator {
  return page.getByRole("region", { name: "Слушать здесь", exact: true });
}

function bookButton(page: Page): Locator {
  return bookSection(page).locator("button.book-go");
}

function videoSlider(page: Page): Locator {
  return videoDeck(page).getByRole("slider", { name: "Позиция в записи", exact: true });
}

function parseClock(text: string): number {
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

async function readVideoSeconds(page: Page): Promise<number> {
  const text = await videoSlider(page).getAttribute("aria-valuetext");
  if (text === null) throw new Error("Slider has no aria-valuetext");
  const [clock] = text.split(" из ");
  if (clock === undefined) throw new Error(`Unexpected value text: ${text}`);
  return parseClock(clock);
}

async function ytPlayers(page: Page): Promise<FakePlayerRecord[]> {
  return page.evaluate(() => {
    const state = (window as unknown as { __yt?: FakeYtState }).__yt;
    return state === undefined ? [] : state.players;
  });
}

async function ytCalls(page: Page, method: string): Promise<FakeCall[]> {
  return page.evaluate((name) => {
    const state = (window as unknown as { __yt?: FakeYtState }).__yt;
    return (state?.calls ?? []).filter((call) => call.method === name);
  }, method);
}

async function callCount(page: Page, method: string): Promise<number> {
  return (await ytCalls(page, method)).length;
}

async function lastYtCall(page: Page, method: string): Promise<FakeCall | null> {
  const calls = await ytCalls(page, method);
  return calls[calls.length - 1] ?? null;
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

async function actionableButton(scope: Locator, name: string): Promise<Locator> {
  const matches = scope.getByRole("button", { name, exact: true });
  await expect.poll(async () => matches.count()).toBeGreaterThan(0);
  const count = await matches.count();
  if (count === 1) return matches.first();
  for (let index = 0; index < count; index += 1) {
    const candidate = matches.nth(index);
    const hit = await candidate.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return false;
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
      const top = document.elementFromPoint(x, y);
      return top !== null && (top === node || node.contains(top));
    });
    if (hit) return candidate;
  }
  return matches.first();
}

async function expandIfNarrow(page: Page): Promise<void> {
  const expand = videoDeck(page).getByRole("button", { name: "Развернуть плеер", exact: true });
  if (await expand.isVisible()) {
    await expand.click();
    await expect(videoDeck(page)).toHaveClass(/\bexpanded\b/);
  }
}

interface ScreenHit {
  label: string;
  ok: boolean;
  hit: string;
}

interface ScreenGeometry {
  width: number;
  height: number;
  hits: ScreenHit[];
}

async function readScreenGeometry(page: Page): Promise<ScreenGeometry> {
  return page.evaluate(() => {
    const box = document.querySelector<HTMLElement>(".video-deck .video-screen");
    if (box === null) return { width: 0, height: 0, hits: [] };
    const rect = box.getBoundingClientRect();
    const inset = Math.min(6, rect.width / 8, rect.height / 8);
    const points = [
      { label: "center", x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
      { label: "top-left", x: rect.left + inset, y: rect.top + inset },
      { label: "top-right", x: rect.right - inset, y: rect.top + inset },
      { label: "bottom-left", x: rect.left + inset, y: rect.bottom - inset },
      { label: "bottom-right", x: rect.right - inset, y: rect.bottom - inset },
    ];
    const hits = points.map((point) => {
      const inViewport =
        point.x >= 0 &&
        point.y >= 0 &&
        point.x <= window.innerWidth &&
        point.y <= window.innerHeight;
      const top = inViewport ? document.elementFromPoint(point.x, point.y) : null;
      const ok = top !== null && (top === box || box.contains(top));
      return {
        label: point.label,
        ok,
        hit: top === null ? "null" : top.tagName.toLowerCase(),
      };
    });
    return { width: rect.width, height: rect.height, hits };
  });
}

async function expectScreenClean(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const geometry = await readScreenGeometry(page);
        return (
          geometry.width >= 200 && geometry.height >= 200 && geometry.hits.every((hit) => hit.ok)
        );
      },
      { timeout: 4000 },
    )
    .toBe(true);
  const geometry = await readScreenGeometry(page);
  expect(geometry.width).toBeGreaterThanOrEqual(200);
  expect(geometry.height).toBeGreaterThanOrEqual(200);
  for (const hit of geometry.hits) {
    expect(hit.ok, `${hit.label} hits ${hit.hit}`).toBe(true);
  }
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const widths = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          body: document.body.scrollWidth,
          inner: window.innerWidth,
          deck: document.querySelector(".video-deck")?.getBoundingClientRect().right ?? 0,
        }));
        return (
          widths.scroll <= widths.inner &&
          widths.body <= widths.inner &&
          widths.deck <= widths.inner + 0.5
        );
      },
      { timeout: 4000 },
    )
    .toBe(true);
}

async function openCatalogFromHeader(page: Page): Promise<void> {
  await page.locator("header").getByRole("link", { name: "Каталог", exact: true }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
}

async function openFromCatalog(
  page: Page,
  query: string,
  slug: string,
  title: string,
): Promise<void> {
  const search = page.getByRole("search").getByRole("searchbox", { name: "Поиск" });
  await expect(search).toBeVisible();
  await search.fill(query);
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(query);
  const link = page.locator(`a[href="/item/${slug}"]`).first();
  await expect(link).toBeVisible();
  await link.evaluate((node) => {
    node.scrollIntoView({ block: "center" });
  });
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/item/${slug}$`));
  await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
  await waitForHydration(page);
}

async function transformAnimationSources(page: Page): Promise<string[]> {
  return videoDeck(page).evaluate((root) => {
    const problems: string[] = [];
    const nodes = [root, ...root.querySelectorAll<HTMLElement>("*")];
    for (const node of nodes) {
      const style = getComputedStyle(node);
      const properties = style.transitionProperty
        .split(",")
        .map((item) => item.trim().toLowerCase());
      const durations = style.transitionDuration
        .split(",")
        .map((item) => Number.parseFloat(item) || 0);
      properties.forEach((property, index) => {
        const duration = durations[index % durations.length] ?? 0;
        if ((property === "transform" || property === "all") && duration > 0) {
          problems.push(`transition ${property} ${duration}s on ${node.tagName}`);
        }
      });
    }
    for (const animation of root.getAnimations({ subtree: true })) {
      if (animation.playState !== "running") continue;
      const effect = animation.effect;
      if (!(effect instanceof KeyframeEffect)) continue;
      const moves = effect.getKeyframes().some((frame) => {
        const transform = (frame as unknown as Record<string, unknown>).transform;
        return typeof transform === "string" && transform !== "none";
      });
      if (moves) problems.push(`animation on ${animation.constructor.name}`);
    }
    return problems;
  });
}

test("book page shows the YouTube block and requests nothing from YouTube before the click", async ({
  page,
}) => {
  const requests = await installYoutube(page);
  await openVideoBook(page);
  await expect(
    page.getByRole("heading", { level: 1, name: VIDEO_TITLE, exact: true }),
  ).toBeVisible();

  const section = bookSection(page);
  await expect(section).toBeVisible();
  await expectBookLabel(page, "Слушать здесь");

  const note = section.locator("p.book-note");
  await expect(note).toContainText(
    "Видео с канала издательства АРДИС на YouTube. Если скрыть видео, звук остановится.",
  );
  const out = note.getByRole("link", {
    name: "Открыть на YouTube (в новой вкладке)",
    exact: true,
  });
  await expect(out).toBeVisible();
  await expect(out).toHaveAttribute("href", WATCH_URL);
  await expect(out).toHaveAttribute("target", "_blank");
  await expect(out).toHaveAttribute("rel", "noopener noreferrer");
  await expect(out).toContainText("Открыть на YouTube");

  const mainLink = page.getByRole("link", { name: /Где слушать/ });
  await expect(mainLink).toBeVisible();
  await expect(mainLink).toHaveAttribute("href", "https://books.yandex.ru/audiobooks/H9AKqVto");

  expect(requests).toEqual([]);
  const dom = await page.evaluate(() => ({
    yt: "__yt" in window || "YT" in window,
    frames: document.querySelectorAll("iframe").length,
    scripts: document.querySelectorAll('script[src*="youtube"]').length,
  }));
  expect(dom).toEqual({ yt: false, frames: 0, scripts: 0 });
});

test("click opens the video player, creates one YT player and sets data-video", async ({
  page,
}) => {
  const requests = await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);

  const deck = videoDeck(page);
  await expect(deck).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-video", "");
  await expect(page.locator("html")).not.toHaveAttribute("data-deck", /.*/);
  await expect(audioDeck(page)).toHaveCount(0);

  const players = await ytPlayers(page);
  expect(players).toHaveLength(1);
  const player = players[0];
  if (player === undefined) throw new Error("YT player missing");
  expect(player.videoId).toBe(VIDEO_ID);
  expect(player.host).toBe("https://www.youtube-nocookie.com");
  expect(player.width).toBe("100%");
  expect(player.height).toBe("100%");
  expect(player.playerVars).toMatchObject({
    playsinline: 1,
    rel: 0,
    origin: await page.evaluate(() => location.origin),
  });
  expect(requests.filter((address) => address === IFRAME_API_URL)).toHaveLength(1);
  expect(await page.locator(".video-deck .video-screen .fake-yt").count()).toBe(1);
  expect(await page.evaluate(() => navigator.mediaSession?.metadata?.title ?? null)).toBeNull();
  await expectBookLabel(page, "Пауза");
  await expandIfNarrow(page);

  await expect(deck.locator("h2").first()).toHaveText(VIDEO_TITLE);
  await expect(deck.getByText(VIDEO_AUTHOR, { exact: true }).first()).toBeAttached();
  await expect(deck.getByText("Канал АРДИС", { exact: true }).first()).toBeAttached();
  await expect(deck.locator("p.video-warning")).toHaveText("Если скрыть видео, звук остановится.");
  await expect(videoSlider(page)).toHaveAttribute("aria-valuetext", /^\d+:\d{2} из 1:30:00$/);
  await expect(deck.getByRole("button", { name: "Назад на 15 секунд", exact: true })).toHaveCount(
    1,
  );
  await expect(deck.getByRole("button", { name: "Вперёд на 30 секунд", exact: true })).toHaveCount(
    1,
  );
  await expect(deck.getByRole("button", { name: "Закрыть плеер", exact: true })).toHaveCount(1);
  const playPause = await actionableButton(deck, "Пауза");
  await expect(playPause).toBeVisible();

  const speed = deck.getByRole("combobox", { name: "Скорость", exact: true });
  await expect(speed).toHaveCount(1);
  expect(await speed.evaluate((node) => node.tagName)).toBe("SELECT");
  const sleep = deck.getByRole("combobox", { name: "Таймер сна", exact: true });
  await expect(sleep).toHaveCount(1);
  expect(await sleep.evaluate((node) => node.tagName)).toBe("SELECT");
  expect(
    await sleep
      .locator("option")
      .evaluateAll((nodes) =>
        nodes.map((node) => [node.getAttribute("value") ?? "", (node.textContent ?? "").trim()]),
      ),
  ).toEqual([
    ["off", "Выключен"],
    ["15", "15 минут"],
    ["30", "30 минут"],
    ["45", "45 минут"],
    ["end", "До конца записи"],
  ]);

  const terms = deck.getByRole("link", { name: "Условия YouTube", exact: true });
  await expect(terms).toHaveAttribute("href", "https://www.youtube.com/t/terms");
  await expect(terms).toHaveAttribute("target", "_blank");
  const privacy = deck.getByRole("link", { name: "Конфиденциальность", exact: true });
  await expect(privacy).toHaveAttribute("href", "/privacy");

  const targets = await deck.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("button, select, input[type=range], a")]
      .map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          label:
            node.getAttribute("aria-label") ??
            node.textContent?.trim().slice(0, 40) ??
            node.tagName,
          width: rect.width,
          height: rect.height,
        };
      })
      .filter((target) => target.width > 0 && target.height > 0),
  );
  expect(targets.length).toBeGreaterThan(0);
  for (const target of targets) {
    expect(target.width, `${target.label} width`).toBeGreaterThanOrEqual(43.99);
    expect(target.height, `${target.label} height`).toBeGreaterThanOrEqual(43.99);
  }
  await expectScreenClean(page);
});

test("pause and play work from the player button and from the book button", async ({ page }) => {
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  await expectBookLabel(page, "Пауза");

  const pauseCallsBefore = await callCount(page, "pauseVideo");
  const playCallsBefore = await callCount(page, "playVideo");
  const pause = await actionableButton(videoDeck(page), "Пауза");
  await pause.click();
  await expect.poll(() => callCount(page, "pauseVideo")).toBeGreaterThan(pauseCallsBefore);
  await expect.poll(() => ytPlayerState(page, 0)).toBe(2);
  await expectBookLabel(page, "Продолжить");

  const play = await actionableButton(videoDeck(page), "Играть");
  await expect(play).toBeVisible();
  await play.click();
  await expect.poll(() => callCount(page, "playVideo")).toBeGreaterThan(playCallsBefore);
  await waitForPlaying(page, 0);
  await expectBookLabel(page, "Пауза");

  const bookPauseCalls = await callCount(page, "pauseVideo");
  await clickBookButton(page);
  await expect.poll(() => callCount(page, "pauseVideo")).toBeGreaterThan(bookPauseCalls);
  await expect.poll(() => ytPlayerState(page, 0)).toBe(2);
  await expectBookLabel(page, "Продолжить");

  const bookPlayCalls = await callCount(page, "playVideo");
  await clickBookButton(page);
  await expect.poll(() => callCount(page, "playVideo")).toBeGreaterThan(bookPlayCalls);
  await waitForPlaying(page, 0);
  await expectBookLabel(page, "Пауза");
});

test("skip buttons and the slider seek through seekTo", async ({ page }) => {
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  await expandIfNarrow(page);
  const deck = videoDeck(page);
  const pause = await actionableButton(deck, "Пауза");
  await pause.click();
  await expect.poll(() => ytPlayerState(page, 0)).toBe(2);
  const slider = videoSlider(page);

  const seeksBefore = await callCount(page, "seekTo");
  const forward = await actionableButton(deck, "Вперёд на 30 секунд");
  await forward.click();
  await expect.poll(() => callCount(page, "seekTo")).toBeGreaterThan(seeksBefore);
  const forwardSeek = await lastYtCall(page, "seekTo");
  expect(Number(forwardSeek?.args[0])).toBeGreaterThan(29);
  expect(Number(forwardSeek?.args[0])).toBeLessThan(32);
  expect(forwardSeek?.args[1]).toBe(true);
  await expect.poll(() => readVideoSeconds(page)).toBeGreaterThanOrEqual(29);
  await expect.poll(() => readVideoSeconds(page)).toBeLessThanOrEqual(32);

  const backBefore = await callCount(page, "seekTo");
  const back = await actionableButton(deck, "Назад на 15 секунд");
  await back.click();
  await expect.poll(() => callCount(page, "seekTo")).toBeGreaterThan(backBefore);
  const backSeek = await lastYtCall(page, "seekTo");
  expect(Number(backSeek?.args[0])).toBeGreaterThan(14);
  expect(Number(backSeek?.args[0])).toBeLessThan(18);
  expect(backSeek?.args[1]).toBe(true);
  await expect.poll(() => readVideoSeconds(page)).toBeGreaterThanOrEqual(14);
  await expect.poll(() => readVideoSeconds(page)).toBeLessThanOrEqual(17);

  await slider.focus();
  const homeBefore = await callCount(page, "seekTo");
  await page.keyboard.press("Home");
  await expect.poll(() => callCount(page, "seekTo")).toBeGreaterThan(homeBefore);
  const homeSeek = await lastYtCall(page, "seekTo");
  expect(homeSeek?.args[0]).toBe(0);
  expect(homeSeek?.args[1]).toBe(true);
  await expect.poll(() => readVideoSeconds(page)).toBe(0);

  const endBefore = await callCount(page, "seekTo");
  await page.keyboard.press("End");
  await expect.poll(() => callCount(page, "seekTo")).toBeGreaterThan(endBefore);
  const endSeek = await lastYtCall(page, "seekTo");
  expect(endSeek?.args[0]).toBe(5400);
  expect(endSeek?.args[1]).toBe(true);
  await expect.poll(() => readVideoSeconds(page)).toBe(5400);
});

test("speed select applies setPlaybackRate and the sleep select offers its options", async ({
  page,
}) => {
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  await expandIfNarrow(page);
  const deck = videoDeck(page);
  const speed = deck.getByRole("combobox", { name: "Скорость", exact: true });
  expect(await speed.evaluate((node) => node.tagName)).toBe("SELECT");
  const speedCallsBefore = await callCount(page, "setPlaybackRate");
  await speed.selectOption("1.5");
  await expect.poll(() => callCount(page, "setPlaybackRate")).toBeGreaterThan(speedCallsBefore);
  expect((await lastYtCall(page, "setPlaybackRate"))?.args).toEqual([1.5]);
  await expect(speed).toHaveValue("1.5");

  const sleep = deck.getByRole("combobox", { name: "Таймер сна", exact: true });
  expect(await sleep.evaluate((node) => node.tagName)).toBe("SELECT");
  expect(
    await sleep
      .locator("option")
      .evaluateAll((nodes) =>
        nodes.map((node) => [node.getAttribute("value") ?? "", (node.textContent ?? "").trim()]),
      ),
  ).toEqual([
    ["off", "Выключен"],
    ["15", "15 минут"],
    ["30", "30 минут"],
    ["45", "45 минут"],
    ["end", "До конца записи"],
  ]);
  await sleep.selectOption("15");
  await expect(sleep).toHaveValue("15");
  await sleep.selectOption("off");
  await expect(sleep).toHaveValue("off");
});

test("position is saved while playing, survives reload and resumes with Продолжить", async ({
  page,
}) => {
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  await expandIfNarrow(page);
  await expect.poll(() => readVideoSeconds(page), { timeout: 5000 }).toBeGreaterThan(0);
  const deck = videoDeck(page);
  const forward = await actionableButton(deck, "Вперёд на 30 секунд");
  for (let step = 0; step < 4; step += 1) {
    await forward.click();
  }
  await expect.poll(() => readVideoSeconds(page)).toBeGreaterThanOrEqual(119);
  await expect.poll(() => readVideoSeconds(page)).toBeLessThanOrEqual(130);
  const pause = await actionableButton(deck, "Пауза");
  await pause.click();
  await expect.poll(() => ytPlayerState(page, 0)).toBe(2);

  const storedPosition = () =>
    page.evaluate(() => {
      const raw = window.localStorage.getItem("na-sluh:player:v1");
      if (raw === null) return 0;
      const data = JSON.parse(raw) as { positions?: Record<string, { at: number }> };
      const records = Object.values(data.positions ?? {});
      return records.reduce((best, record) => Math.max(best, record.at), 0);
    });
  await expect.poll(storedPosition).toBeGreaterThanOrEqual(119);
  const stored = await storedPosition();

  await page.reload();
  await waitForHydration(page);
  await expectBookLabel(page, "Продолжить");
  await clickBookButton(page);
  await expect(videoDeck(page)).toBeVisible();
  await waitForPlayer(page, 1);
  await waitForPlaying(page, 0);
  await expandIfNarrow(page);
  const seeks = await ytCalls(page, "seekTo");
  const firstSeek = seeks[0];
  expect(firstSeek?.args[1]).toBe(true);
  expect(Math.abs(Number(firstSeek?.args[0]) - stored)).toBeLessThanOrEqual(1);
  await expect.poll(() => readVideoSeconds(page)).toBeGreaterThanOrEqual(Math.floor(stored) - 2);
  await expect.poll(() => readVideoSeconds(page)).toBeLessThanOrEqual(Math.floor(stored) + 30);
});

test("client navigation keeps the same YouTube player alive", async ({ page }) => {
  const requests = await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  await page.evaluate(() => {
    const w = window as unknown as { __frameNode?: Element | null; __hostNode?: Element | null };
    const frame = document.querySelector(".video-screen .fake-yt");
    w.__frameNode = frame;
    w.__hostNode = frame?.parentElement ?? null;
  });
  await openCatalogFromHeader(page);
  await expect(videoDeck(page)).toBeVisible();
  await expect.poll(() => ytPlayerState(page, 0)).toBe(1);
  const players = await ytPlayers(page);
  expect(players).toHaveLength(1);
  expect(players[0]?.destroyed).toBe(false);
  expect(await callCount(page, "destroy")).toBe(0);
  const same = await page.evaluate(() => {
    const w = window as unknown as { __frameNode?: Element | null; __hostNode?: Element | null };
    const frame = document.querySelector(".video-screen .fake-yt");
    return frame !== null && frame === w.__frameNode && frame.parentElement === w.__hostNode;
  });
  expect(same).toBe(true);
  expect(requests.filter((address) => address === IFRAME_API_URL)).toHaveLength(1);
});

test("hiding the tab pauses the video and shows the hidden warning", async ({ page }) => {
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  await expectBookLabel(page, "Пауза");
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
  const pauseCalls = await callCount(page, "pauseVideo");
  await page.evaluate(() => {
    const probe = (window as unknown as { __visibilityProbe: { hidden: boolean } })
      .__visibilityProbe;
    probe.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => callCount(page, "pauseVideo")).toBeGreaterThan(pauseCalls);
  await expect.poll(() => ytPlayerState(page, 0)).toBe(2);
  await expectBookLabel(page, "Продолжить");
  await expandIfNarrow(page);
  const warning = videoDeck(page).locator("p.video-warning");
  await expect(warning).toHaveText("Видео скрыто. Воспроизведение остановлено.");
  const hiddenPlay = await actionableButton(videoDeck(page), "Играть");
  await expect(hiddenPlay).toBeVisible();

  const playCalls = await callCount(page, "playVideo");
  await page.evaluate(() => {
    const probe = (window as unknown as { __visibilityProbe: { hidden: boolean } })
      .__visibilityProbe;
    probe.hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(250);
  expect(await callCount(page, "playVideo")).toBe(playCalls);
  expect(await ytPlayerState(page, 0)).toBe(2);
  await expect(warning).toHaveText("Видео скрыто. Воспроизведение остановлено.");
  const play = await actionableButton(videoDeck(page), "Играть");
  await play.click();
  await waitForPlaying(page, 0);
  await expect(warning).toHaveText("Если скрыть видео, звук остановится.");
  await expect(bookButton(page)).toContainText("Пауза");
});

test("low screen: scrolling the video fully out of view pauses it", async ({ page }) => {
  await page.setViewportSize({ width: 812, height: 375 });
  await installYoutube(page);
  await openVideoBook(page);
  await page.evaluate(() => window.localStorage.clear());
  await clickBookButton(page);
  await expect(videoDeck(page)).toBeVisible();
  await waitForPlayer(page, 1);
  await page.evaluate(() => {
    const box = document.querySelector<HTMLElement>(".video-deck .video-screen");
    if (box === null) return;
    const rect = box.getBoundingClientRect();
    window.scrollBy(0, rect.top);
  });
  await expect
    .poll(
      async () => {
        const state = await ytPlayerState(page, 0);
        return state === 1 || state === 2;
      },
      { timeout: 8000 },
    )
    .toBe(true);
  if ((await ytPlayerState(page, 0)) !== 1) {
    const play = await actionableButton(videoDeck(page), "Играть");
    await play.click();
    await waitForPlaying(page, 0);
  }

  const pauseCalls = await callCount(page, "pauseVideo");
  await page.evaluate(() => {
    const box = document.querySelector<HTMLElement>(".video-deck .video-screen");
    if (box === null) throw new Error("video-screen missing");
    const rect = box.getBoundingClientRect();
    const docTop = rect.top + window.scrollY;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const below = docTop + rect.height + 30;
    if (below <= max) {
      window.scrollTo(0, below);
    } else if (docTop - window.innerHeight - 30 >= 0) {
      window.scrollTo(0, docTop - window.innerHeight - 30);
    } else {
      window.scrollTo(0, max);
    }
  });
  await expect
    .poll(() => callCount(page, "pauseVideo"), { timeout: 4000 })
    .toBeGreaterThan(pauseCalls);

  await page.evaluate(() => {
    const box = document.querySelector<HTMLElement>(".video-deck .video-screen");
    if (box === null) return;
    const rect = box.getBoundingClientRect();
    window.scrollBy(0, rect.top);
  });
  const warning = videoDeck(page).locator("p.video-warning");
  await expect(warning).toHaveText("Видео скрыто. Воспроизведение остановлено.");
  const play = await actionableButton(videoDeck(page), "Играть");
  await expect(play).toBeVisible();
  await expectBookLabel(page, "Продолжить");
  await play.click();
  await waitForPlaying(page, 0);
  await expect(warning).toHaveText("Если скрыть видео, звук остановится.");
});

test("error 150 shows Видео недоступно and retry creates a new player", async ({ page }) => {
  await installYoutube(page);
  await openVideoBook(page);
  await setYtConfig(page, { errorCode: 150 });
  await clickBookButton(page);
  await expect(videoDeck(page)).toBeVisible();
  await waitForPlayer(page, 1);
  const errorText = videoDeck(page).getByText("Видео недоступно", { exact: true }).first();
  await expect(errorText).toBeVisible({ timeout: 5000 });
  await expandIfNarrow(page);
  await expect(errorText).toBeVisible();
  const retry = videoDeck(page).getByRole("button", { name: "Повторить", exact: true });
  await expect(retry).toBeVisible();
  const youtubeLink = videoDeck(page).getByRole("link", { name: "На YouTube", exact: true });
  await expect(youtubeLink).toBeVisible();
  await expect(youtubeLink).toHaveAttribute("href", WATCH_URL);
  await expect(videoSlider(page)).toBeHidden();
  await expect(
    videoDeck(page).getByRole("button", { name: "Назад на 15 секунд", exact: true }),
  ).toBeHidden();
  await expect(
    videoDeck(page).getByRole("button", { name: "Вперёд на 30 секунд", exact: true }),
  ).toBeHidden();
  await expect(videoDeck(page).getByRole("button", { name: "Играть", exact: true })).toBeHidden();
  await expect(videoDeck(page).getByRole("button", { name: "Пауза", exact: true })).toBeHidden();

  await setYtConfig(page, { errorCode: null });
  await retry.click();
  await waitForPlayer(page, 2);
  await expect.poll(() => ytPlayerState(page, 1), { timeout: 5000 }).toBe(1);
  const players = await ytPlayers(page);
  expect(players[0]?.destroyed).toBe(true);
  expect(players[1]?.videoId).toBe(VIDEO_ID);
  expect(players[1]?.destroyed).toBe(false);
  await expect(errorText).toBeHidden();
  const playPause = await actionableButton(videoDeck(page), "Пауза");
  await expect(playPause).toBeVisible();
});

test("blocked autoplay leaves the player paused with Играть", async ({ page }) => {
  await installYoutube(page);
  await openVideoBook(page);
  await setYtConfig(page, { autoplayBlocked: true });
  await clickBookButton(page);
  await expect(videoDeck(page)).toBeVisible();
  await waitForPlayer(page, 1);
  const play = await actionableButton(videoDeck(page), "Играть");
  await expect(play).toBeVisible({ timeout: 5000 });
  await expectBookLabel(page, "Продолжить");
  expect(await ytPlayerState(page, 0)).not.toBe(1);
  expect(await callCount(page, "playVideo")).toBeGreaterThanOrEqual(1);
  await play.click();
  await waitForPlaying(page, 0);
  await expectBookLabel(page, "Пауза");
});

test("closing the player destroys the YT player, clears data-video and keeps focus off body", async ({
  page,
}) => {
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  await expandIfNarrow(page);
  const deck = videoDeck(page);
  const close = await actionableButton(deck, "Закрыть плеер");
  await expect(close).toBeVisible();
  await close.click();
  await expect(videoDeck(page)).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator("html")).not.toHaveAttribute("data-video", /.*/);
  await expect(page.locator("html")).not.toHaveAttribute("data-deck", /.*/);
  await expect.poll(async () => (await ytPlayers(page))[0]?.destroyed ?? false).toBe(true);
  expect(await callCount(page, "destroy")).toBeGreaterThanOrEqual(1);
  expect(await page.locator(".fake-yt").count()).toBe(0);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const node = document.activeElement;
        if (node === null || node === document.body) return false;
        if (!(node instanceof HTMLElement)) return false;
        const rect = node.getBoundingClientRect();
        return node.isConnected && rect.width > 0 && rect.height > 0;
      }),
    )
    .toBe(true);
});

test("starting LibriVox audio destroys the video and returning starts a new video player", async ({
  page,
}) => {
  await serveAudio(page);
  const requests = await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  await openCatalogFromHeader(page);
  await expect(videoDeck(page)).toBeVisible();
  expect((await ytPlayers(page))[0]?.destroyed).toBe(false);
  await openFromCatalog(
    page,
    "Охота на электроовец",
    "ohota-na-elektroovets",
    "Охота на электроовец",
  );

  const libriButton = bookButton(page);
  await expect(libriButton).toBeVisible();
  await libriButton.evaluate((node) => {
    node.scrollIntoView({ block: "center" });
  });
  await libriButton.click();
  const audio = audioDeck(page);
  await expect(audio).toBeVisible();
  await expect.poll(async () => (await ytPlayers(page))[0]?.destroyed ?? false).toBe(true);
  await expect.poll(() => callCount(page, "destroy")).toBeGreaterThanOrEqual(1);
  await expect(videoDeck(page)).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator("html")).toHaveAttribute("data-deck", "");
  await expect(page.locator("html")).not.toHaveAttribute("data-video", /.*/);
  await expect(libriButton).toHaveAttribute("data-state", "playing");
  await expect(audio.getByRole("slider", { name: "Позиция в выпуске", exact: true })).toBeVisible();

  await openCatalogFromHeader(page);
  await openFromCatalog(page, "Пикник на обочине", "piknik-na-obochine", VIDEO_TITLE);
  const videoButton = bookButton(page);
  await expect(videoButton).toBeVisible();
  await videoButton.evaluate((node) => {
    node.scrollIntoView({ block: "center" });
  });
  await videoButton.click();
  await expect(videoDeck(page)).toBeVisible();
  await waitForPlayer(page, 2);
  await expect.poll(() => ytPlayerState(page, 1)).toBe(1);
  const players = await ytPlayers(page);
  expect(players[0]?.destroyed).toBe(true);
  expect(players[1]?.destroyed).toBe(false);
  expect(players[1]?.videoId).toBe(VIDEO_ID);
  await expect(audioDeck(page)).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator("html")).toHaveAttribute("data-video", "");
  await expect(page.locator("html")).not.toHaveAttribute("data-deck", /.*/);
  await expectBookLabel(page, "Пауза");
  expect(requests.filter((address) => address === IFRAME_API_URL)).toHaveLength(1);
});

test("the video box is at least 200 by 200 with nothing over it at 1440, 1024, 375 and 320", async ({
  page,
}) => {
  await installYoutube(page);
  const sizes = [
    { width: 1440, height: 900, narrow: false },
    { width: 1024, height: 900, narrow: false },
    { width: 375, height: 812, narrow: true },
    { width: 320, height: 568, narrow: true },
  ];
  for (const size of sizes) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await openVideoBook(page);
    await page.evaluate(() => window.localStorage.clear());
    await startVideo(page);
    const deck = videoDeck(page);
    if (size.narrow) {
      await expect(deck).not.toHaveClass(/\bexpanded\b/);
      await expect(
        deck.getByRole("button", { name: "Развернуть плеер", exact: true }),
      ).toBeVisible();
      await expectScreenClean(page);
      await deck.getByRole("button", { name: "Развернуть плеер", exact: true }).click();
      await expect(deck).toHaveClass(/\bexpanded\b/);
      await expectScreenClean(page);
    } else {
      await expectScreenClean(page);
    }
  }
});

test("no horizontal overflow on /, /catalog and the video book page at 1440 and 1024", async ({
  page,
}) => {
  await installYoutube(page);
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await openVideoBook(page);
    await page.evaluate(() => window.localStorage.clear());
    await startVideo(page);
    const deckBox = await videoDeck(page).boundingBox();
    expect(deckBox).not.toBeNull();
    if (deckBox === null) throw new Error("video deck has no box");
    expect(deckBox.width).toBeGreaterThanOrEqual(435.5);
    expect(deckBox.width).toBeLessThanOrEqual(546.5);
    expect(deckBox.x + deckBox.width).toBeLessThanOrEqual(width + 0.5);
    await expectNoHorizontalOverflow(page);

    await openCatalogFromHeader(page);
    await expect(videoDeck(page)).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.locator("header").getByRole("link", { name: "На слух", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/");
    await expect(page.locator("main").first()).toBeVisible();
    await expect(videoDeck(page)).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
});

test("phone dock: expanding and collapsing keeps the frame node and keeps playing", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, PHONE_ONLY);
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  const deck = videoDeck(page);
  await expect(deck).not.toHaveClass(/\bexpanded\b/);
  const expandButton = deck.getByRole("button", { name: "Развернуть плеер", exact: true });
  await expect(expandButton).toBeVisible();
  await expect(deck).toContainText(VIDEO_TITLE);
  await expect(deck).toContainText(VIDEO_AUTHOR);
  const miniPlay = await actionableButton(deck, "Пауза");
  await expect(miniPlay).toBeVisible();
  await expectScreenClean(page);

  await page.evaluate(() => {
    const w = window as unknown as { __frameNode?: Element | null; __hostNode?: Element | null };
    const frame = document.querySelector(".video-screen .fake-yt");
    w.__frameNode = frame;
    w.__hostNode = frame?.parentElement ?? null;
  });
  const pauseCalls = await callCount(page, "pauseVideo");
  const destroyCalls = await callCount(page, "destroy");
  const sameFrame = () =>
    page.evaluate(() => {
      const w = window as unknown as { __frameNode?: Element | null; __hostNode?: Element | null };
      const frame = document.querySelector(".video-screen .fake-yt");
      return frame !== null && frame === w.__frameNode && frame.parentElement === w.__hostNode;
    });

  await expandButton.click();
  await expect(deck).toHaveClass(/\bexpanded\b/);
  await expect(deck.getByRole("button", { name: "Свернуть", exact: true })).toBeVisible();
  await expect.poll(() => ytPlayerState(page, 0)).toBe(1);
  expect(await callCount(page, "pauseVideo")).toBe(pauseCalls);
  expect(await callCount(page, "destroy")).toBe(destroyCalls);
  expect(await sameFrame()).toBe(true);
  await expectScreenClean(page);

  await page.keyboard.press("Escape");
  await expect(deck).not.toHaveClass(/\bexpanded\b/);
  await expect(expandButton).toBeVisible();
  await expect.poll(() => ytPlayerState(page, 0)).toBe(1);
  expect(await callCount(page, "pauseVideo")).toBe(pauseCalls);
  expect(await callCount(page, "destroy")).toBe(destroyCalls);
  expect(await sameFrame()).toBe(true);
  await expectScreenClean(page);

  await expandButton.click();
  await expect(deck).toHaveClass(/\bexpanded\b/);
  const fold = await actionableButton(deck, "Свернуть");
  await fold.click();
  await expect(deck).not.toHaveClass(/\bexpanded\b/);
  await expect.poll(() => ytPlayerState(page, 0)).toBe(1);
  expect(await callCount(page, "pauseVideo")).toBe(pauseCalls);
  expect(await callCount(page, "destroy")).toBe(destroyCalls);
  expect(await sameFrame()).toBe(true);
  await expectScreenClean(page);
});

test("reduced motion runs no transform animations in the video player", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  const deck = videoDeck(page);
  expect(await transformAnimationSources(page)).toEqual([]);
  const expand = deck.getByRole("button", { name: "Развернуть плеер", exact: true });
  if (await expand.isVisible()) {
    await expand.click();
    await expect(deck).toHaveClass(/\bexpanded\b/);
    expect(await transformAnimationSources(page)).toEqual([]);
  }
});

test("CSP header allows the YouTube frame and script sources", async ({ page }) => {
  const response = await page.goto("/");
  expect(response).not.toBeNull();
  const csp = response?.headers()["content-security-policy"] ?? "";
  expect(csp).not.toBe("");
  const directives = new Map<string, string[]>();
  for (const part of csp.split(";")) {
    const tokens = part
      .trim()
      .split(/\s+/)
      .filter((token) => token !== "");
    const name = tokens[0];
    if (name !== undefined) directives.set(name, tokens.slice(1));
  }
  expect(directives.get("frame-src") ?? []).toContain("https://www.youtube-nocookie.com");
  expect(directives.get("script-src") ?? []).toContain("https://www.youtube.com");
  expect(directives.get("default-src")).toEqual(["'self'"]);
  expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
});
