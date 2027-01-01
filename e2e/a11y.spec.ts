import { expect, type Locator, type Page, test } from "@playwright/test";
import { inkFor } from "../src/home/format";
import { exportShelf } from "../src/marks/marks";
import { SHELF_KEY } from "../src/marks/store";

const VIDEO_BOOK = "/item/piknik-na-obochine";
const PODCAST = "/item/podkast-o-mashinnom-obuchenii";
const LIBRIVOX_BOOK = "/item/ohota-na-elektroovets";
const EPISODE_7 = "Тестовый выпуск 7";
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

function audioDeck(page: Page): Locator {
  return page.getByRole("region", { name: "Плеер", exact: true });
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

async function openFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Фильтры/ });
  if (!(await toggle.isVisible())) return;
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await expect
      .poll(async () => {
        if ((await toggle.getAttribute("aria-expanded")) === "true") return true;
        await toggle.click({ timeout: 1000 }).catch(() => {});
        return (await toggle.getAttribute("aria-expanded")) === "true";
      })
      .toBe(true);
  }
  const id = await toggle.getAttribute("aria-controls");
  if (id !== null) {
    await page
      .locator(`#${id}`)
      .evaluate((node) =>
        Promise.all(
          node.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
        ),
      );
  }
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
  await openFilters(page);
  await form.topic.focus();
  await form.topic.selectOption("games");
  await expect.poll(() => new URL(page.url()).searchParams.get("topic")).toBe("games");
  await expect(form.topic).toBeFocused();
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
  await expect(page.getByRole("link", { name: /Listen on YouTube/ })).toBeVisible();
  expect(await misread(page), "book with a YouTube recording").toEqual([]);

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
