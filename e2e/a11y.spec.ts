import { expect, type Locator, type Page, test } from "@playwright/test";
import { inkFor } from "../src/home/format";
import { exportShelf } from "../src/marks/marks";
import { SHELF_KEY } from "../src/marks/store";

const VIDEO_BOOK = "/item/piknik-na-obochine";
const PODCAST = "/item/podkast-o-mashinnom-obuchenii";
const LIBRIVOX_BOOK = "/item/ohota-na-elektroovets";
const EPISODE_7 = "Тестовый выпуск 7";
const IFRAME_API_URL = "https://www.youtube.com/iframe_api";
const AUDIO_ROUTE = "https://example.org/e2e/audio-*.wav";
const SHELF_SLUG = "podkast-o-mashinnom-obuchenii";
const RECORD_COLOURS = ["#dbc158", "#f5d166"] as const;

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

async function serveAudio(page: Page, before?: (requestNumber: number) => Promise<void>) {
  const body = LONG_WAV;
  const total = body.length;
  let requests = 0;
  await page.route(AUDIO_ROUTE, async (route) => {
    requests += 1;
    const current = requests;
    if (before !== undefined) await before(current);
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

interface FakePlayerRecord {
  state: number;
  destroyed: boolean;
  ready: boolean;
}

interface FakeYtState {
  players: FakePlayerRecord[];
  calls: { player: number; method: string }[];
  fail: (code: number) => void;
}

const FAKE_YT_API = `
(() => {
  const state = {
    players: [],
    calls: [],
    fail(code) {
      if (last !== null) last.fail(code);
    },
  };
  window.__yt = state;
  let last = null;
  function Player(element, options) {
    const node = typeof element === "string" ? document.getElementById(element) : element;
    if (!(node instanceof HTMLElement)) throw new Error("YT.Player needs an element");
    const opts = options || {};
    const events = opts.events || {};
    const record = {
      index: state.players.length,
      videoId: typeof opts.videoId === "string" ? opts.videoId : null,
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
    const duration = 5400;
    let time = 0;
    let since = null;
    let playing = false;
    let destroyed = false;
    let readySent = false;
    let ytState = -1;
    const now = () => performance.now();
    const currentTime = () => {
      if (!playing || since === null) return time;
      return Math.min(duration, Math.max(0, time + ((now() - since) / 1000)));
    };
    const freeze = () => {
      if (playing && since !== null) time = currentTime();
      since = null;
    };
    const setState = (next) => {
      ytState = next;
      record.state = next;
    };
    const call = (name, run) => {
      state.calls.push({ player: record.index, method: name });
      return run();
    };
    const emit = (name, payload) => {
      const handler = events[name];
      if (typeof handler !== "function") return;
      setTimeout(() => {
        if (destroyed) return;
        handler(Object.assign({ target: api }, payload || {}));
      }, 0);
    };
    const api = {
      getCurrentTime() {
        return call("getCurrentTime", currentTime);
      },
      getDuration() {
        return call("getDuration", () => (readySent ? duration : 0));
      },
      getPlayerState() {
        return call("getPlayerState", () => ytState);
      },
      playVideo() {
        return call("playVideo", () => {
          if (destroyed || playing) return;
          playing = true;
          since = now();
          setState(1);
          emit("onStateChange", { data: 1 });
        });
      },
      pauseVideo() {
        return call("pauseVideo", () => {
          if (destroyed || !playing) return;
          freeze();
          playing = false;
          setState(2);
          emit("onStateChange", { data: 2 });
        });
      },
      seekTo(seconds) {
        return call("seekTo", () => {
          if (destroyed) return;
          const next = Number(seconds);
          if (!Number.isFinite(next)) return;
          time = Math.max(0, Math.min(duration, next));
          since = playing ? now() : null;
        });
      },
      setPlaybackRate(value) {
        return call("setPlaybackRate", () => {
          if (destroyed) return;
          const next = Number(value);
          if (!Number.isFinite(next) || next <= 0) return;
          if (playing) {
            freeze();
            since = now();
          }
        });
      },
      destroy() {
        return call("destroy", () => {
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
    }, 30);
    last = {
      fail(code) {
        if (!destroyed) emit("onError", { data: code });
      },
    };
    return api;
  }
  window.YT = {
    Player,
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

async function installYoutube(page: Page): Promise<void> {
  await page.route(
    (url) => /youtube/i.test(url.href),
    async (route) => {
      const address = route.request().url();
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

function bookButton(page: Page): Locator {
  return page.getByRole("region", { name: "Слушать здесь", exact: true }).locator("button.book-go");
}

async function openVideoBook(page: Page): Promise<void> {
  await page.goto(VIDEO_BOOK);
  await waitForHydration(page);
  await expect(bookButton(page)).toBeVisible();
}

async function expandIfNarrow(page: Page): Promise<void> {
  const deck = videoDeck(page);
  const expand = deck.getByRole("button", { name: "Развернуть плеер", exact: true });
  if (await expand.isVisible()) {
    await expand.click();
    await expect(deck).toHaveClass(/\bexpanded\b/);
  }
}

async function lastPlayerState(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const state = (window as unknown as { __yt?: FakeYtState }).__yt;
    const players = state?.players ?? [];
    const last = players[players.length - 1];
    return last === undefined ? null : last.state;
  });
}

async function startVideo(page: Page): Promise<void> {
  const button = bookButton(page);
  await button.evaluate((node) => {
    node.scrollIntoView({ block: "center" });
  });
  await button.click();
  await expect(videoDeck(page)).toBeVisible();
  await expect
    .poll(
      async () =>
        page.evaluate(
          () => (window as unknown as { __yt?: FakeYtState }).__yt?.players.length ?? 0,
        ),
      {
        timeout: 5000,
      },
    )
    .toBeGreaterThan(0);
  await expect.poll(() => lastPlayerState(page), { timeout: 5000 }).toBe(1);
  await expandIfNarrow(page);
}

async function triggerVideoFailure(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = (window as unknown as { __yt?: FakeYtState }).__yt;
    state?.fail(150);
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface ContrastSample {
  selector: string;
  colour: string;
  background: string;
  ratio: number;
}

async function accentContrast(
  page: Page,
  deckSelector: string,
  colour: string,
  selectors: string[],
): Promise<ContrastSample[]> {
  return page.evaluate(
    ({ deckSelector: selector, bg, ink, targets }) => {
      const deck = document.querySelector<HTMLElement>(selector);
      if (deck === null) {
        return targets.map((target) => ({
          selector: target,
          colour: "missing deck",
          background: "missing deck",
          ratio: 0,
        }));
      }
      deck.style.setProperty("--bg", bg);
      deck.style.setProperty("--ink", ink);

      type Rgba = [number, number, number, number];
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context === null) {
        return targets.map((target) => ({
          selector: target,
          colour: "no canvas",
          background: "no canvas",
          ratio: 0,
        }));
      }
      const resolve = (css: string): Rgba => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = "rgba(0, 0, 0, 0)";
        context.fillStyle = css;
        context.fillRect(0, 0, 1, 1);
        const data = context.getImageData(0, 0, 1, 1).data;
        return [data[0] ?? 0, data[1] ?? 0, data[2] ?? 0, (data[3] ?? 0) / 255];
      };
      const over = (top: Rgba, bottom: Rgba): Rgba => {
        const alpha = top[3] + bottom[3] * (1 - top[3]);
        if (alpha <= 0) return [0, 0, 0, 0];
        const mix = (index: 0 | 1 | 2) =>
          (top[index] * top[3] + bottom[index] * bottom[3] * (1 - top[3])) / alpha;
        return [mix(0), mix(1), mix(2), alpha];
      };
      const backgroundOf = (element: Element): Rgba => {
        const layers: Rgba[] = [];
        for (let node: Element | null = element; node !== null; node = node.parentElement) {
          const layer = resolve(getComputedStyle(node).backgroundColor);
          if (layer[3] <= 0) continue;
          layers.push(layer);
          if (layer[3] >= 0.999) break;
        }
        let result: Rgba = [255, 255, 255, 1];
        for (let index = layers.length - 1; index >= 0; index -= 1) {
          const layer = layers[index];
          if (layer !== undefined) result = over(layer, result);
        }
        return result;
      };
      const linear = (channel: number): number => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (value: Rgba): number =>
        0.2126 * linear(value[0]) + 0.7152 * linear(value[1]) + 0.0722 * linear(value[2]);

      const samples: ContrastSample[] = [];
      for (const target of targets) {
        const nodes = [...deck.querySelectorAll<HTMLElement>(target)];
        if (nodes.length === 0) {
          samples.push({ selector: target, colour: "missing", background: "missing", ratio: 0 });
          continue;
        }
        for (const node of nodes) {
          const foreground = resolve(getComputedStyle(node).color);
          const background = backgroundOf(node);
          const text = foreground[3] >= 0.999 ? foreground : over(foreground, background);
          const light = Math.max(luminance(text), luminance(background));
          const dark = Math.min(luminance(text), luminance(background));
          const ratio = (light + 0.05) / (dark + 0.05);
          samples.push({
            selector: target,
            colour: `rgba(${Math.round(text[0])}, ${Math.round(text[1])}, ${Math.round(text[2])}, ${text[3].toFixed(2)})`,
            background: `rgba(${Math.round(background[0])}, ${Math.round(background[1])}, ${Math.round(background[2])}, ${background[3].toFixed(2)})`,
            ratio,
          });
        }
      }
      return samples;
    },
    {
      deckSelector,
      bg: colour,
      ink: inkFor(colour),
      targets: selectors,
    },
  );
}

async function expectAccentContrast(
  page: Page,
  deckSelector: string,
  selectors: string[],
): Promise<void> {
  for (const colour of RECORD_COLOURS) {
    const samples = await accentContrast(page, deckSelector, colour, selectors);
    expect(samples.length, `${colour} samples`).toBeGreaterThan(0);
    for (const sample of samples) {
      expect(
        sample.ratio,
        `${colour} ${sample.selector}: ${sample.colour} on ${sample.background}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
}

function catalogForm(page: Page) {
  const form = page.getByRole("search");
  return {
    search: form.getByRole("searchbox", { name: "Поиск" }),
    topic: form.getByRole("combobox", { name: "Тема" }),
  };
}

async function seedShelfOnce(page: Page, value: string): Promise<void> {
  await page.addInitScript(
    ({ key, raw }) => {
      const marker = "__e2e_a11y_seeded__";
      if (localStorage.getItem(marker) !== null) return;
      localStorage.setItem(key, raw);
      localStorage.setItem(marker, "1");
    },
    { key: SHELF_KEY, raw: value },
  );
}

test("video deck accent text meets 4.5 to 1 contrast for record colours", async ({ page }) => {
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  await expectAccentContrast(page, ".video-deck", [
    ".video-status",
    ".video-trouble > span",
    ".video-trouble a",
  ]);
});

test("audio deck cassette note meets 4.5 to 1 contrast for record colours", async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await serveAudio(page, async (requestNumber) => {
    if (requestNumber === 1) await gate;
  });
  try {
    await page.goto(PODCAST);
    await waitForHydration(page);
    const row = page
      .getByRole("region", { name: "Свежие выпуски", exact: true })
      .getByRole("listitem")
      .filter({ hasText: EPISODE_7 });
    await row.locator("button.fresh-play").click();
    const deck = audioDeck(page);
    await expect(deck).toBeVisible();
    await expect(deck.locator(".tape-note")).toBeVisible();
    await expectAccentContrast(page, ".deck", [".tape-note"]);
  } finally {
    release();
  }
});

test("video failure is announced by a live region that existed before the failure", async ({
  page,
}) => {
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  const liveCount = await page.evaluate(() => {
    const regions = [
      ...document.querySelectorAll<HTMLElement>('[role="status"], [role="alert"], output'),
    ];
    (window as unknown as { __a11yLiveBefore?: HTMLElement[] }).__a11yLiveBefore = regions;
    return regions.length;
  });
  expect(liveCount).toBeGreaterThan(0);

  await triggerVideoFailure(page);
  const deck = videoDeck(page);
  await expect(deck.getByText("Видео недоступно", { exact: true }).first()).toBeVisible({
    timeout: 5000,
  });
  const announced = await page.evaluate(() => {
    const regions =
      (window as unknown as { __a11yLiveBefore?: HTMLElement[] }).__a11yLiveBefore ?? [];
    return regions
      .filter((node) => node.isConnected)
      .map((node) => (node.textContent ?? "").trim())
      .filter((text) => text.includes("Видео недоступно"));
  });
  expect(announced.length).toBeGreaterThan(0);
});

test("video failure focuses retry, and a successful retry focuses the play button", async ({
  page,
}) => {
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  const deck = videoDeck(page);
  const play = deck.locator(".video-play");
  await play.focus();
  await expect(play).toBeFocused();

  await triggerVideoFailure(page);
  const errorText = deck.getByText("Видео недоступно", { exact: true }).first();
  await expect(errorText).toBeVisible({ timeout: 5000 });
  const retry = deck.getByRole("button", { name: "Повторить", exact: true });
  await expect(retry).toBeVisible();
  await expect(retry).toBeFocused();

  await retry.click();
  await expect(play).toHaveAttribute("aria-label", "Пауза", { timeout: 5000 });
  await expect.poll(() => lastPlayerState(page), { timeout: 5000 }).toBe(1);
  await expect(play).toBeFocused();
});

test("saved load failure is exposed as an alert or status region", async ({ page }) => {
  const raw = exportShelf({
    marks: { [SHELF_SLUG]: "want" },
    links: [],
    pending: {},
  });
  await seedShelfOnce(page, raw);
  await page.route("**/api/entries", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "Не получилось" }),
    });
  });
  await page.goto("/saved");
  const message = "Не получилось загрузить записи";
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  const exposed = await page.evaluate((text) => {
    const regions = [
      ...document.querySelectorAll<HTMLElement>('[role="alert"], [role="status"], output'),
    ];
    return regions.some((node) => (node.textContent ?? "").includes(text));
  }, message);
  expect(exposed, "error text is inside an alert or status region").toBe(true);
});

test("saved retry while the request still fails leaves focus off body", async ({ page }) => {
  const raw = exportShelf({
    marks: { [SHELF_SLUG]: "want" },
    links: [],
    pending: {},
  });
  await seedShelfOnce(page, raw);
  let attempts = 0;
  await page.route("**/api/entries", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    attempts += 1;
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "Не получилось" }),
    });
  });
  await page.goto("/saved");
  const message = "Не получилось загрузить записи";
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  const retry = page.getByRole("button", { name: "Попробовать ещё", exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect.poll(() => attempts, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const active = document.activeElement;
          return active !== null && active !== document.body && active !== document.documentElement;
        }),
      { timeout: 3000 },
    )
    .toBe(true);
});

test("catalogue pagination focuses main, while filters keep focus", async ({ page }) => {
  await page.goto("/catalog");
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
  const pagination = page.getByRole("navigation", { name: "Страницы" });
  await expect(pagination).toBeVisible();
  const label = await pagination.innerText();
  const match = /Страница\s+1\s+из\s+(\d+)/.exec(label);
  expect(match, "pagination page count").not.toBeNull();
  const pages = Number(match?.[1] ?? "0");
  expect(pages).toBeGreaterThanOrEqual(2);
  const main = page.locator("main");
  const pageParam = () => new URL(page.url()).searchParams.get("page");

  await pagination.getByRole("link", { name: "Дальше", exact: true }).click();
  await expect.poll(pageParam).toBe("2");
  await expect(pagination.getByRole("link", { name: "Назад", exact: true })).toBeVisible();
  await expect(main).toBeFocused();

  await pagination.getByRole("link", { name: "Назад", exact: true }).click();
  await expect.poll(pageParam).toBeNull();
  await expect(pagination.getByRole("link", { name: "Дальше", exact: true })).toBeVisible();
  await expect(main).toBeFocused();

  const beforeLast = pages === 2 ? "/catalog" : `/catalog?page=${pages - 1}`;
  await page.goto(beforeLast);
  await expect(pagination).toContainText(`Страница ${pages - 1} из ${pages}`);
  const lastNext = pagination.getByRole("link", { name: "Дальше", exact: true });
  await expect(lastNext).toBeVisible();
  await lastNext.click();
  await expect.poll(pageParam).toBe(String(pages));
  await expect(pagination.getByRole("link", { name: "Дальше", exact: true })).toHaveCount(0);
  await expect(main).toBeFocused();

  await page.goto("/catalog");
  const form = catalogForm(page);
  await form.search.fill("игр");
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("игр");
  await expect(form.search).toBeFocused();
  await form.topic.focus();
  await form.topic.selectOption("games");
  await expect.poll(() => new URL(page.url()).searchParams.get("topic")).toBe("games");
  await expect(form.topic).toBeFocused();
});

test("expanded phone video sheet makes the skip link inert and restores it on collapse", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await installYoutube(page);
  await openVideoBook(page);
  await startVideo(page);
  const deck = videoDeck(page);
  await expect(deck).toHaveClass(/\bexpanded\b/);

  const skipState = async (focusIt: boolean) =>
    page.evaluate((shouldFocus) => {
      const skip = document.querySelector<HTMLElement>(".skip");
      if (skip === null) return { found: false, inert: false, focused: false };
      let inert = false;
      for (let node: HTMLElement | null = skip; node !== null; node = node.parentElement) {
        if (node.inert || node.hasAttribute("inert")) {
          inert = true;
          break;
        }
      }
      if (shouldFocus) skip.focus();
      return {
        found: true,
        inert,
        focused: document.activeElement === skip,
      };
    }, focusIt);

  const expanded = await skipState(true);
  expect(expanded.found).toBe(true);
  expect(expanded.inert, "skip link or an ancestor is inert while expanded").toBe(true);
  expect(expanded.focused, "skip link cannot be focused while expanded").toBe(false);

  await deck.getByRole("button", { name: "Свернуть", exact: true }).click();
  await expect(deck).not.toHaveClass(/\bexpanded\b/);
  const collapsed = await skipState(true);
  expect(collapsed.inert, "skip link is not inert after collapse").toBe(false);
  expect(collapsed.focused, "skip link receives focus after collapse").toBe(true);
});

test("LibriVox link accessible name starts with visible link text in both languages", async ({
  page,
}) => {
  const pages = [
    { path: LIBRIVOX_BOOK, lang: "ru", visible: "Страница на LibriVox" },
    { path: `/en${LIBRIVOX_BOOK}`, lang: "en", visible: "Page on LibriVox" },
  ] as const;
  for (const entry of pages) {
    await page.goto(entry.path);
    await expect(page.locator("html")).toHaveAttribute("lang", entry.lang);
    const section = page.getByRole("region", {
      name: entry.lang === "ru" ? "Слушать здесь" : "Listen here",
      exact: true,
    });
    const link = section.locator(".book-note a");
    await expect(link).toBeVisible();
    const visible = (await link.evaluate((node) => (node.textContent ?? "").trim())).replace(
      /\s+/g,
      " ",
    );
    expect(visible).toBe(entry.visible);
    await expect(link).toHaveAccessibleName(new RegExp(`^${escapeRegExp(visible)}`));
  }
});

test("shelf reports a successfully added link with a status message in the page language", async ({
  page,
}) => {
  const languages = [
    {
      path: "/saved",
      lang: "ru",
      url: "https://example.org/a11y-ru",
      title: "Мой любимый подкаст",
    },
    {
      path: "/en/saved",
      lang: "en",
      url: "https://example.org/a11y-en",
      title: "My favourite podcast",
    },
  ] as const;
  for (const entry of languages) {
    await page.goto(entry.path);
    await expect(page.locator("html")).toHaveAttribute("lang", entry.lang);
    const section = page.locator("section.shelf");
    await expect(section).toBeVisible();
    const form = section.locator("form.shelf-form");
    await form.locator('input[name="url"]').fill(entry.url);
    await form.locator('input[name="title"]').fill(entry.title);
    await form.locator('button[type="submit"]').click();
    await expect(section.getByRole("link", { name: entry.title, exact: true })).toBeVisible();
    const texts = await section.locator('[role="status"]').allTextContents();
    const messages = texts.map((text) => text.trim()).filter((text) => text !== "");
    expect(messages.length, `${entry.path} has a non-empty status message`).toBeGreaterThan(0);
    const message = messages.join(" | ");
    if (entry.lang === "ru") {
      expect(message, `${entry.path} status is in Russian`).toMatch(/[А-Яа-яЁё]/);
    } else {
      expect(message, `${entry.path} status is in English`).toMatch(/[A-Za-z]/);
      expect(message, `${entry.path} status has no Russian`).not.toMatch(/[А-Яа-яЁё]/);
    }
  }
});

/** Russian names on an English page that a screen reader would read with an English voice. */
async function misread(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const cyrillic = /[А-Яа-яЁё]/;
    const russian = (node: Element) => node.closest("[lang]")?.getAttribute("lang") === "ru";
    const found: string[] = [];
    for (const node of document.querySelectorAll("body [aria-label], body [alt], body [title]")) {
      for (const attribute of ["aria-label", "alt", "title"]) {
        const value = node.getAttribute(attribute);
        if (value === null || !cyrillic.test(value)) continue;
        // Marking an English phrase as Russian would only move the problem.
        if (!russian(node) || /^[A-Za-z]{3,}/.test(value)) found.push(`${attribute}="${value}"`);
      }
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
      const parent = text.parentElement;
      const value = text.textContent ?? "";
      if (parent === null || !cyrillic.test(value) || russian(parent)) continue;
      if (parent.closest('[role="status"], [role="alert"], output, [aria-live]') === null) continue;
      found.push(`announcement: ${value}`);
    }
    return found;
  });
}

test("English pages give Russian names to screen readers as Russian", async ({ page }) => {
  await serveAudio(page);
  await installYoutube(page);
  const listen = page.getByRole("region", { name: "Listen here", exact: true });

  await page.goto(`/en${PODCAST}`);
  await waitForHydration(page);
  const row = page.locator("button.fresh-play").first();
  await row.click();
  await expect(page.getByRole("region", { name: "Player", exact: true })).toBeVisible();
  expect(await misread(page), "podcast with the audio player").toEqual([]);

  await page.goto(`/en${LIBRIVOX_BOOK}`);
  await waitForHydration(page);
  await expect(listen).toBeVisible();
  expect(await misread(page), "LibriVox book").toEqual([]);

  await page.goto(`/en${VIDEO_BOOK}`);
  await waitForHydration(page);
  await listen.locator("button.book-go").click();
  await expect(page.getByRole("region", { name: "YouTube player", exact: true })).toBeVisible();
  expect(await misread(page), "book with the video player").toEqual([]);

  for (const path of ["/en", "/en/catalog"]) {
    await page.goto(path);
    await waitForHydration(page);
    expect(await misread(page), path).toEqual([]);
  }
});

test("English shelf gives Russian names to screen readers as Russian", async ({ page }) => {
  const raw = exportShelf({
    marks: { [SHELF_SLUG]: "want" },
    links: [{ url: "https://example.org/a11y-shelf", title: "Мой подкаст" }],
    pending: {},
  });
  await seedShelfOnce(page, raw);
  await page.goto("/en/saved");
  await waitForHydration(page);
  const shelf = page.locator("section.shelf");
  await expect(shelf.getByRole("link", { name: "Мой подкаст" })).toBeVisible();
  expect(await misread(page), "saved page").toEqual([]);
  await shelf
    .getByRole("button", { name: /Мой подкаст/ })
    .first()
    .click();
  await expect(shelf.locator('[role="status"]')).toContainText("Мой подкаст");
  expect(await misread(page), "after removing a link").toEqual([]);
});
