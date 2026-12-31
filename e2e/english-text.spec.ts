import { expect, type Page, test } from "@playwright/test";

/**
 * English pages must not show Russian interface text outside elements marked lang="ru".
 * Russian titles, authors, notes, narrators, episodes and covers are data: they are marked
 * lang="ru" by the page and skipped here. Every other Cyrillic string is a finding.
 */
export async function russianLeft(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const cyrillic = /[\u0400-\u04FF]/;
    const findings: string[] = [];
    const paintAttrs = ["data-text", "data-letter", "data-other", "data-ink"] as const;
    const textAttrs = ["aria-label", "aria-valuetext", "placeholder", "title", "alt"] as const;

    const normal = (value: string) => value.replace(/\s+/g, " ").trim();
    const hasCyrillic = (value: string) => cyrillic.test(value);
    // Data quoted inside an English label: the same words stand on the page under lang="ru".
    const data = [...document.querySelectorAll('body [lang="ru"]')]
      .map((element) => normal(element.textContent ?? ""))
      .filter((text) => text.length > 2)
      .sort((a, b) => b.length - a.length);
    const unquoted = (value: string) =>
      data.reduce((rest, text) => rest.split(text).join(""), value);
    // The document language on <html> or <body> is not a content marker: the page itself
    // is being checked. Only a nested lang="ru" marks Russian content.
    const withinRu = (element: Element) => {
      const marked = element.closest('[lang="ru"]');
      return marked !== null && marked !== document.documentElement && marked !== document.body;
    };
    const label = (element: Element) => {
      const tag = element.tagName.toLowerCase();
      const className = element.classList[0];
      return className === undefined ? tag : `${tag}.${className}`;
    };
    const add = (element: Element, attr: string, value: string) => {
      findings.push(`${label(element)}[${attr}] ${JSON.stringify(value)}`);
    };

    const shownCache = new WeakMap<Element, boolean>();
    const shown = (element: Element): boolean => {
      const cached = shownCache.get(element);
      if (cached !== undefined) return cached;
      let visible = true;
      let node: Element | null = element;
      while (node !== null && visible) {
        if (
          node.hasAttribute("hidden") ||
          node.hasAttribute("inert") ||
          (node as HTMLElement).inert === true
        ) {
          visible = false;
          break;
        }
        const style = getComputedStyle(node);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.visibility === "collapse"
        ) {
          visible = false;
          break;
        }
        node = node.parentElement;
      }
      shownCache.set(element, visible);
      return visible;
    };

    // Visible text nodes, including text a screen reader never hears (aria-hidden drawings).
    const skippedParents = new Set([
      "script",
      "style",
      "noscript",
      "option",
      "template",
      "textarea",
    ]);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (parent === null) return NodeFilter.FILTER_REJECT;
        if (skippedParents.has(parent.tagName.toLowerCase())) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (parent === null) continue;
      const text = normal(node.nodeValue ?? "");
      if (text === "" || !hasCyrillic(text)) continue;
      if (withinRu(parent) || !shown(parent)) continue;
      add(parent, "text", text);
    }

    for (const element of document.body.querySelectorAll("*")) {
      if (withinRu(element) || !shown(element)) continue;
      const ariaHidden = element.closest('[aria-hidden="true"]') !== null;

      for (const attr of paintAttrs) {
        const value = element.getAttribute(attr);
        if (value === null) continue;
        const text = normal(value);
        if (text !== "" && hasCyrillic(text)) add(element, attr, text);
      }

      if (element instanceof HTMLOptionElement) {
        const text = normal(element.textContent ?? "");
        if (text !== "" && hasCyrillic(text)) add(element, "text", text);
      }

      for (const attr of textAttrs) {
        if (ariaHidden && (attr === "aria-label" || attr === "aria-valuetext")) continue;
        const value = element.getAttribute(attr);
        if (value === null) continue;
        const text = normal(value);
        if (text !== "" && hasCyrillic(unquoted(text))) add(element, attr, text);
      }

      if (
        element instanceof HTMLInputElement &&
        (element.type === "button" || element.type === "submit" || element.type === "reset")
      ) {
        const text = normal(element.value);
        if (text !== "" && hasCyrillic(text)) add(element, "value", text);
      }

      if (element instanceof HTMLButtonElement) {
        const text = normal(element.getAttribute("value") ?? "");
        if (text !== "" && hasCyrillic(text)) add(element, "value", text);
      }
    }

    // The document title may contain the record title (the h1); everything else must be English.
    const rawTitle = normal(document.title);
    if (rawTitle !== "" && hasCyrillic(rawTitle)) {
      const heading = normal(document.querySelector("h1")?.textContent ?? "");
      let rest = rawTitle;
      if (heading !== "") {
        if (rest === heading) rest = "";
        else if (rest.startsWith(`${heading} — `)) rest = rest.slice(heading.length + 3);
        else if (rest.endsWith(` — ${heading}`))
          rest = rest.slice(0, rest.length - heading.length - 3);
      }
      if (hasCyrillic(rest)) {
        findings.push(`title[document] ${JSON.stringify(rawTitle)}`);
      }
    }

    return findings;
  });
}

async function expectNoRussian(page: Page, where: string): Promise<void> {
  const found = await russianLeft(page);
  expect(found, `Russian text left on ${where}`).toEqual([]);
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("load");
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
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

const SHELF_KEY = "nasluh-shelf";
const SEED_MARKER = "__textcheck_seeded__";

function shelfJson(
  marks: Record<string, string>,
  links: { url: string; title: string }[] = [],
): string {
  return JSON.stringify({ app: "na-sluh", version: 1, marks, links, pending: {} });
}

async function seedStorageOnce(page: Page, values: Record<string, string>): Promise<void> {
  await page.addInitScript(
    ({ marker, entries }) => {
      if (localStorage.getItem(marker) !== null) return;
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
      localStorage.setItem(marker, "1");
    },
    { marker: SEED_MARKER, entries: values },
  );
}

const PODCAST = "/en/item/podkast-o-mashinnom-obuchenii";
const LIBRIVOX_BOOK = "/en/item/ohota-na-elektroovets";
const VIDEO_BOOK = "/en/item/piknik-na-obochine";
const YOUTUBE_CHANNEL = "/en/item/istorii-seriy-i-infakt";
const AUDIO_DRAMA = "/en/item/model-dlya-sborki";
const AUDIO_ROUTE = "https://example.org/e2e/audio-*.wav";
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

interface AudioOptions {
  /** One address answers 500 while this returns true. */
  broken?: { url: string; isBroken: () => boolean };
}

async function serveAudio(page: Page, options: AudioOptions = {}): Promise<void> {
  const body = LONG_WAV;
  const total = body.length;
  await page.route(AUDIO_ROUTE, async (route) => {
    const request = route.request();
    if (
      options.broken !== undefined &&
      request.url() === options.broken.url &&
      options.broken.isBroken()
    ) {
      await route.fulfill({ status: 500, contentType: "text/plain", body: "" });
      return;
    }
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

for (const activity of ["train", "cook", "clean", "work", "sleep"] as const) {
  test(`English home: ${activity}, time ends and pieces`, async ({ page }) => {
    const urls = [
      `/en?do=${activity}`,
      `/en?do=${activity}&time=20`,
      `/en?do=${activity}&time=45`,
      `/en?do=${activity}&time=120`,
      `/en?do=${activity}&pieces=1`,
    ];
    if (activity === "cook") urls.unshift("/en");
    for (const url of urls) {
      await page.goto(url);
      await settle(page);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expectNoRussian(page, url);
    }
  });
}

test("English catalog: plain, filtered, nothing found and page 2", async ({ page }) => {
  const states = [
    { url: "/en/catalog", ready: ".catalog-results .patch .block" },
    {
      url: `/en/catalog?q=${encodeURIComponent("игр")}&topic=games&kind=youtube&sitting=hour`,
      ready: ".catalog-results .patch .block",
    },
    { url: `/en/catalog?q=${encodeURIComponent("щщщъ")}`, ready: ".empty .tangle-reset" },
    { url: "/en/catalog?page=2", ready: ".pagination" },
  ];
  for (const { url, ready } of states) {
    await page.goto(url);
    await expect(page.locator(ready).first()).toBeVisible();
    await settle(page);
    await expectNoRussian(page, url);
  }
});

test("English item: podcast with episodes", async ({ page }) => {
  await page.goto(PODCAST);
  await expect(page.locator(".fresh .fresh-row").first()).toBeVisible();
  await settle(page);
  await expectNoRussian(page, PODCAST);
});

test("English item: YouTube channel", async ({ page }) => {
  await page.goto(YOUTUBE_CHANNEL);
  await expect(page.locator(".feature h1")).toBeVisible();
  await settle(page);
  await expectNoRussian(page, YOUTUBE_CHANNEL);
});

test("English item: audiobook with LibriVox chapters, list open too", async ({ page }) => {
  await page.goto(LIBRIVOX_BOOK);
  await expect(page.locator("main .actions .book-go")).toBeVisible();
  await settle(page);
  await expectNoRussian(page, LIBRIVOX_BOOK);
  const details = page.locator("details.book-chapters");
  await details.locator("summary").click();
  await expect(details).toHaveAttribute("open", "");
  await expect(details.locator(".fresh-row").first()).toBeVisible();
  await settle(page);
  await expectNoRussian(page, `${LIBRIVOX_BOOK} (chapters open)`);
});

test("English item: YouTube book", async ({ page }) => {
  await page.goto(VIDEO_BOOK);
  await expect(page.getByRole("link", { name: /Listen on YouTube/ })).toBeVisible();
  await settle(page);
  await expectNoRussian(page, VIDEO_BOOK);
});

test("English item: audio drama", async ({ page }) => {
  await page.goto(AUDIO_DRAMA);
  await expect(page.locator(".feature h1")).toBeVisible();
  await settle(page);
  await expectNoRussian(page, AUDIO_DRAMA);
});

test("English saved: empty", async ({ page }) => {
  await page.goto("/en/saved");
  await expect(page.locator(".shelf")).toBeVisible();
  await expect(page.locator(".fold-empty .empty").first()).toBeVisible();
  await settle(page);
  await expectNoRussian(page, "/en/saved empty");
});

test("English saved: marks of every kind and a shelf link", async ({ page }) => {
  await seedStorageOnce(page, {
    [SHELF_KEY]: shelfJson(
      {
        "podkast-o-mashinnom-obuchenii": "want",
        "ohota-na-elektroovets": "done",
        "model-dlya-sborki": "on",
        "piknik-na-obochine": "no",
      },
      [{ url: "https://example.org/show", title: "Example show" }],
    ),
  });
  await page.goto("/en/saved");
  await expect(page.locator(".patch .block")).toHaveCount(4);
  await expect(page.locator("a.shelf-link")).toBeVisible();
  await settle(page);
  await expectNoRussian(page, "/en/saved with marks");
});

test("English saved: shelf file error", async ({ page }) => {
  await seedStorageOnce(page, {
    [SHELF_KEY]: shelfJson({ "podkast-o-mashinnom-obuchenii": "want" }, [
      { url: "https://example.org/show", title: "Example show" },
    ]),
  });
  await page.goto("/en/saved");
  await expect(page.locator("a.shelf-link")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{ not json", "utf8"),
  });
  await expect(page.locator(".shelf .shelf-message[role='alert']")).toBeVisible();
  await settle(page);
  await expectNoRussian(page, "/en/saved shelf file error");
});

test("English saved: records fail to load", async ({ page }) => {
  await seedStorageOnce(page, {
    [SHELF_KEY]: shelfJson({ "podkast-o-mashinnom-obuchenii": "want" }),
  });
  await page.route("**/api/entries", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "failed" }),
    });
  });
  await page.goto("/en/saved");
  await expect(page.locator(".saved-message")).toBeVisible();
  await expect(page.locator(".saved-message button")).toBeVisible();
  await settle(page);
  await expectNoRussian(page, "/en/saved load error");
});

test("English privacy", async ({ page }) => {
  await page.goto("/en/privacy");
  await expect(page.locator("main h1")).toBeVisible();
  await settle(page);
  await expectNoRussian(page, "/en/privacy");
});

test("English 404 pages", async ({ page }) => {
  for (const path of ["/en/nothing-here", "/en/item/nothing-here"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.locator("main h1")).toBeVisible();
    await settle(page);
    await expectNoRussian(page, path);
  }
});

test("English podcast player: playing, paused, sleep timer and timer fired", async ({ page }) => {
  await serveAudio(page);
  await page.goto(PODCAST);
  await waitForHydration(page);
  const play = page.locator(".fresh-row button.fresh-play").first();
  await expect(play).toBeVisible();
  await play.click();
  await expect(play).toHaveAttribute("data-state", "playing");
  const deck = page.locator(".deck");
  await expect(deck).toBeVisible();
  const deckPlay = deck.locator(".dk.play");
  await expect(deckPlay).toHaveAttribute("data-on", "");
  const slider = deck.locator('input[type="range"]');
  await expect
    .poll(async () => Number(await slider.getAttribute("max")))
    .toBeGreaterThanOrEqual(119);
  await settle(page);
  await expectNoRussian(page, "podcast player playing");

  await deckPlay.click();
  await expect(deckPlay).not.toHaveAttribute("data-on", "");
  await expect(play).toHaveAttribute("data-state", "paused");
  await settle(page);
  await expectNoRussian(page, "podcast player paused");

  const sleep = deck.locator('select[name="sleep"]');
  await sleep.selectOption("end");
  await expect(sleep).toHaveValue("end");
  await settle(page);
  await expectNoRussian(page, "podcast player sleep timer set");

  await deck.locator('select[name="speed"]').selectOption("2");
  const max = Number(await slider.getAttribute("max"));
  await slider.focus();
  await page.keyboard.press("End");
  await expect.poll(async () => Number(await slider.inputValue())).toBe(max);
  await page.waitForTimeout(400);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => Number(await slider.inputValue())).toBe(max - 5);
  await deckPlay.click();
  await expect
    .poll(
      () =>
        deck.locator(".deck-ticket").evaluate((element) => {
          const match = /translateY\(([-\d.]+)%\)/.exec((element as HTMLElement).style.transform);
          return match ? Number(match[1]) : 100;
        }),
      { timeout: 15000 },
    )
    .toBeLessThan(30);
  await expect(deckPlay).not.toHaveAttribute("data-on", "");
  await settle(page);
  await expectNoRussian(page, "podcast player sleep timer fired");
});

test("English podcast player: source error", async ({ page }) => {
  await serveAudio(page, {
    broken: { url: "https://example.org/e2e/audio-7.wav", isBroken: () => true },
  });
  await page.goto(PODCAST);
  await waitForHydration(page);
  const play = page.locator(".fresh-row button.fresh-play").first();
  await play.click();
  const deck = page.locator(".deck");
  await expect(deck).toBeVisible();
  await expect(deck.locator(".deck-trouble")).toBeVisible({ timeout: 10000 });
  await expect(deck.locator(".dk.play")).toBeVisible();
  await settle(page);
  await expectNoRussian(page, "podcast player source error");
});
