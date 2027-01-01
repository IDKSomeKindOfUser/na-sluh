import { expect, type Locator, type Page, test } from "@playwright/test";

const PODCAST = "/item/podkast-o-mashinnom-obuchenii";
const EPISODE_7 = "Тестовый выпуск 7";
const EPISODE_6 = "Тестовый выпуск 6";
const EPISODE_3 = "Тестовый выпуск 3";
const SHOW = "Machine Learning Podcast";
const EPISODE_7_PAGE = "https://example.org/e2e/podcast-7";
const AUDIO_ROUTE = "https://example.org/e2e/audio-*.wav";
const DESKTOP_ONLY = "Mouse and keyboard tests only run in the desktop project";

/** Two minutes of quiet mono 8-bit PCM, so the episodes do not run out during a test. */
function makeLongWav(): Buffer {
  const rate = 8000;
  const samples = rate * 120;
  const buffer = Buffer.alloc(44 + samples);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples, 40);
  for (let i = 0; i < samples; i += 1) {
    buffer.writeUInt8(128 + Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 36), 44 + i);
  }
  return buffer;
}

const LONG_WAV = makeLongWav();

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

async function waitForHydration(page: Page) {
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

async function openPodcast(page: Page): Promise<void> {
  await page.goto(PODCAST);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await waitForHydration(page);
}

function deck(page: Page): Locator {
  return page.getByRole("region", { name: "Плеер" });
}

function episodeRow(page: Page, title: string): Locator {
  return page
    .getByRole("region", { name: "Свежие выпуски" })
    .getByRole("listitem")
    .filter({ hasText: title });
}

function rowPlay(row: Locator): Locator {
  return row.locator("button.fresh-play");
}

function slider(page: Page): Locator {
  return deck(page).getByRole("slider", { name: "Позиция в выпуске", exact: true });
}

function parseClock(text: string): number {
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

async function readSeconds(page: Page): Promise<number> {
  const text = await slider(page).getAttribute("aria-valuetext");
  if (text === null) throw new Error("Slider has no aria-valuetext");
  const [clock] = text.split(" из ");
  if (clock === undefined) throw new Error(`Unexpected value text: ${text}`);
  return parseClock(clock);
}

async function waitForAudio(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const max = Number(await slider(page).getAttribute("max"));
        return max >= 119 && max <= 120;
      },
      { timeout: 8000 },
    )
    .toBe(true);
}

async function startEpisode(page: Page, title: string): Promise<void> {
  const button = rowPlay(episodeRow(page, title));
  await button.click();
  const player = deck(page);
  await expect(player).toBeVisible();
  // The list button says "Пауза" only once the audio is actually playing.
  await expect(button).toHaveAttribute("aria-label", `Пауза: ${title}`);
  await waitForAudio(page);
}

async function pauseFromDeck(page: Page): Promise<void> {
  const player = deck(page);
  await player.getByRole("button", { name: "Пауза", exact: true }).click();
  await expect(player.getByRole("button", { name: "Играть", exact: true })).toBeVisible();
}

interface TapeState {
  at: number;
  title: string;
  spineTitle: string;
  rootShown: boolean;
  faceShown: boolean;
  faceAtRest: boolean;
  spineShown: boolean;
}

async function readBay(page: Page): Promise<TapeState[]> {
  return deck(page)
    .locator(".deck-bay")
    .evaluate((bay) => {
      const tapes = [...bay.querySelectorAll<HTMLElement>(".tape")].map((tape) => {
        const face = tape.querySelector<HTMLElement>(".tape-face");
        const spine = tape.querySelector<HTMLElement>(".tape-spine");
        const rootShown = getComputedStyle(tape).visibility !== "hidden";
        const faceShown =
          rootShown && face !== null && getComputedStyle(face).visibility !== "hidden";
        const spineShown =
          rootShown && spine !== null && getComputedStyle(spine).visibility !== "hidden";
        const faceTransform = face === null ? "" : getComputedStyle(face).transform;
        return {
          at: Number(tape.dataset.at ?? -1),
          title: tape.querySelector(".tape-title")?.textContent ?? "",
          spineTitle: tape.querySelector(".tape-spine span")?.textContent ?? "",
          rootShown,
          faceShown,
          faceAtRest: faceShown && faceTransform === "none",
          spineShown,
        };
      });
      return tapes.sort((a, b) => a.at - b.at);
    });
}

function hiddenTape(at: number, title: string): TapeState {
  return {
    at,
    title,
    spineTitle: title,
    rootShown: false,
    faceShown: false,
    faceAtRest: false,
    spineShown: false,
  };
}

const BAY_7: TapeState[] = [
  {
    at: 0,
    title: EPISODE_7,
    spineTitle: EPISODE_7,
    rootShown: true,
    faceShown: true,
    faceAtRest: true,
    spineShown: false,
  },
  {
    at: 1,
    title: EPISODE_6,
    spineTitle: EPISODE_6,
    rootShown: true,
    faceShown: false,
    faceAtRest: false,
    spineShown: true,
  },
];

const BAY_6: TapeState[] = [
  hiddenTape(0, EPISODE_7),
  {
    at: 1,
    title: EPISODE_6,
    spineTitle: EPISODE_6,
    rootShown: true,
    faceShown: true,
    faceAtRest: true,
    spineShown: false,
  },
  {
    at: 2,
    title: EPISODE_3,
    spineTitle: EPISODE_3,
    rootShown: true,
    faceShown: false,
    faceAtRest: false,
    spineShown: true,
  },
];

const BAY_3: TapeState[] = [
  hiddenTape(0, EPISODE_7),
  hiddenTape(1, EPISODE_6),
  {
    at: 2,
    title: EPISODE_3,
    spineTitle: EPISODE_3,
    rootShown: true,
    faceShown: true,
    faceAtRest: true,
    spineShown: false,
  },
];

async function expectBay(page: Page, expected: TapeState[]): Promise<void> {
  await expect.poll(async () => readBay(page), { timeout: 8000 }).toEqual(expected);
}

test("1. no player before the first start, the play button opens it with the right cassettes", async ({
  page,
}) => {
  await serveAudio(page);
  await openPodcast(page);
  await expect(page.locator(".deck")).toHaveCount(0);
  await expect(deck(page)).toHaveCount(0);

  const button = rowPlay(episodeRow(page, EPISODE_7));
  await expect(button).toHaveAttribute("aria-label", `Слушать: ${EPISODE_7}`);
  await button.click();

  const player = deck(page);
  await expect(player).toBeVisible();
  await expectBay(page, BAY_7);
  const face = player.locator('.tape[data-at="0"] .tape-face');
  await expect(face).toBeVisible();
  await expect(face.locator(".tape-title")).toHaveText(EPISODE_7);
  await expect(face.locator(".tape-show")).toContainText(SHOW);
  const nextSpine = player.locator('.tape[data-at="1"] .tape-spine');
  await expect(nextSpine).toBeVisible();
  await expect(nextSpine.locator("span")).toHaveText(EPISODE_6);
});

test("2. pausing and playing in the player changes the list button too", async ({ page }) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const player = deck(page);
  const listButton = rowPlay(episodeRow(page, EPISODE_7));
  await expect(listButton).toHaveAttribute("aria-label", `Пауза: ${EPISODE_7}`);
  await expect(listButton).toHaveAttribute("data-state", "playing");

  await player.getByRole("button", { name: "Пауза", exact: true }).click();
  await expect(player.getByRole("button", { name: "Играть", exact: true })).toBeVisible();
  await expect(listButton).toHaveAttribute("aria-label", `Слушать: ${EPISODE_7}`);
  await expect(listButton).toHaveAttribute("data-state", "paused");

  await player.getByRole("button", { name: "Играть", exact: true }).click();
  await expect(player.getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
  await expect(listButton).toHaveAttribute("aria-label", `Пауза: ${EPISODE_7}`);
  await expect(listButton).toHaveAttribute("data-state", "playing");
});

test("3. forward 30 and back 15 move the slider by that much", async ({ page }) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  await pauseFromDeck(page);

  const before = await readSeconds(page);
  await deck(page).getByRole("button", { name: "Вперёд на 30 секунд", exact: true }).click();
  await expect
    .poll(async () => {
      const delta = (await readSeconds(page)) - before;
      return delta >= 28 && delta <= 32;
    })
    .toBe(true);

  const afterForward = await readSeconds(page);
  await deck(page).getByRole("button", { name: "Назад на 15 секунд", exact: true }).click();
  await expect
    .poll(async () => {
      const delta = afterForward - (await readSeconds(page));
      return delta >= 13 && delta <= 17;
    })
    .toBe(true);
});

test("4. slider keyboard steps and mouse drag on desktop", async ({ page, hasTouch }) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  await pauseFromDeck(page);

  const bar = slider(page);
  await bar.focus();
  const start = await readSeconds(page);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => readSeconds(page)).toBe(start + 5);
  await page.keyboard.press("PageUp");
  await expect.poll(() => readSeconds(page)).toBe(start + 65);
  await page.keyboard.press("Home");
  await expect.poll(() => readSeconds(page)).toBe(0);

  // The sound seeks only when the thumb is released; the held value stays put meanwhile.
  await deck(page).getByRole("button", { name: "Играть", exact: true }).click();
  await expect(deck(page).getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
  const box = await bar.boundingBox();
  if (box === null) throw new Error("Slider has no bounding box");
  const max = Number(await bar.getAttribute("max"));
  const middle = max / 2;
  const y = box.y + box.height / 2;
  const startX = box.x + 6;
  const middleX = box.x + box.width / 2;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(startX + ((middleX - startX) * step) / 12, y, { steps: 1 });
  }
  await expect
    .poll(async () => Math.abs((await readSeconds(page)) - middle))
    .toBeLessThanOrEqual(4);
  const held = await readSeconds(page);
  await page.waitForTimeout(700);
  expect(await readSeconds(page)).toBe(held);

  await page.mouse.up();
  const released = await readSeconds(page);
  expect(Math.abs(released - middle)).toBeLessThanOrEqual(5);
  await expect.poll(() => readSeconds(page), { timeout: 5000 }).toBeGreaterThan(released + 1);
});

test("5. the chosen speed is shown and survives closing, reloading and starting again", async ({
  page,
}) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const player = deck(page);
  const speed = player.getByRole("combobox", { name: "Скорость", exact: true });
  await speed.selectOption("1.5");
  await expect(speed).toHaveValue("1.5");
  await expect(player.locator(".rate")).toHaveText("1,5×");

  await player.getByRole("button", { name: "Закрыть плеер", exact: true }).click();
  await expect(page.locator(".deck")).toHaveCount(0, { timeout: 5000 });
  await page.reload();
  await waitForHydration(page);
  await expect(page.locator(".deck")).toHaveCount(0);

  await startEpisode(page, EPISODE_7);
  const again = deck(page);
  await expect(again.getByRole("combobox", { name: "Скорость", exact: true })).toHaveValue("1.5");
  await expect(again.locator(".rate")).toHaveText("1,5×");
});

test("6. next episode moves the bay and disables the button on the last one", async ({ page }) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const player = deck(page);
  const next = player.getByRole("button", { name: "Следующий выпуск", exact: true });
  await expectBay(page, BAY_7);
  await expect(next).toBeEnabled();

  await next.click();
  await expect
    .poll(async () => (await readBay(page)).find((tape) => tape.faceAtRest)?.title)
    .toBe(EPISODE_6);
  await expectBay(page, BAY_6);
  await expect(next).toBeEnabled();

  await next.click();
  await expect
    .poll(async () => (await readBay(page)).find((tape) => tape.faceAtRest)?.title)
    .toBe(EPISODE_3);
  await expectBay(page, BAY_3);
  await expect(next).toBeDisabled();

  const bay = await readBay(page);
  expect(bay.filter((tape) => tape.rootShown)).toHaveLength(1);
  expect(bay.filter((tape) => tape.faceShown && tape.faceAtRest)).toHaveLength(1);
  expect(bay.filter((tape) => tape.spineShown)).toHaveLength(0);
});

test("7. starting episode 3 while the bar is moving from 7 to 6 ends on episode 3", async ({
  page,
}) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const next = deck(page).getByRole("button", { name: "Следующий выпуск", exact: true });
  const row3 = rowPlay(episodeRow(page, EPISODE_3));

  await next.click();
  await row3.click();
  await expect(row3).toHaveAttribute("aria-label", `Пауза: ${EPISODE_3}`);
  await expectBay(page, BAY_3);

  const bay = await readBay(page);
  expect(bay.filter((tape) => tape.rootShown)).toHaveLength(1);
  expect(bay.filter((tape) => tape.spineShown)).toHaveLength(0);
});

test("8. header catalogue link keeps the player playing without reload", async ({ page }) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const player = deck(page);
  await page.evaluate(() => {
    (window as unknown as { __deckMark?: string }).__deckMark = "kept";
  });

  await page.locator("header").getByRole("link", { name: "Каталог", exact: true }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByRole("heading", { level: 1, name: "Каталог", exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __deckMark?: string }).__deckMark)).toBe(
    "kept",
  );
  await expect(player).toBeVisible();
  await expect(player.getByRole("button", { name: "Пауза", exact: true })).toBeVisible();

  const baseline = await readSeconds(page);
  await expect.poll(() => readSeconds(page), { timeout: 6000 }).toBeGreaterThan(baseline + 1);
});

test("9. a source that answers 500 shows the failure, links to the episode and plays after retry", async ({
  page,
}) => {
  let broken = true;
  await serveAudio(page, {
    broken: { url: "https://example.org/e2e/audio-7.wav", isBroken: () => broken },
  });
  await openPodcast(page);
  await rowPlay(episodeRow(page, EPISODE_7)).click();
  const player = deck(page);
  await expect(player).toBeVisible();

  const retry = player.getByRole("button", { name: "Ещё раз", exact: true });
  await expect(retry).toBeVisible({ timeout: 10000 });
  await expect(player.locator("output")).toHaveText("Источник не отвечает");
  const link = player.getByRole("link", { name: "На площадку", exact: true });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", EPISODE_7_PAGE);
  await expect(link).toHaveAttribute("target", "_blank");

  broken = false;
  await retry.click();
  await expect(player.getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
  await expect(rowPlay(episodeRow(page, EPISODE_7))).toHaveAttribute(
    "aria-label",
    `Пауза: ${EPISODE_7}`,
  );
  await expect(rowPlay(episodeRow(page, EPISODE_7))).toHaveAttribute("data-state", "playing");
  await expect(player.locator("output")).toHaveText(`В плеере: ${EPISODE_7}`);
});

test("10. sleep timer until the end stops at the end without switching episodes", async ({
  page,
}) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const player = deck(page);
  const sleep = player.getByRole("combobox", { name: "Таймер сна", exact: true });
  await sleep.selectOption("end");
  await expect(sleep).toHaveValue("end");
  await player.getByRole("combobox", { name: "Скорость", exact: true }).selectOption("2");
  await pauseFromDeck(page);

  const bar = slider(page);
  const max = Number(await bar.getAttribute("max"));
  await bar.focus();
  await page.keyboard.press("End");
  await expect.poll(() => readSeconds(page)).toBe(max);
  // Let the seek to the very end finish before moving back, like a person would.
  await page.waitForTimeout(400);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => readSeconds(page)).toBe(max - 5);

  await player.getByRole("button", { name: "Играть", exact: true }).click();
  await expect(player.getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
  await expect(player.locator("output")).toHaveText(`В плеере: ${EPISODE_7}`);
  await expect(player.locator("output")).toHaveText("Таймер сна остановил выпуск", {
    timeout: 15000,
  });

  await expect(player.getByRole("button", { name: "Играть", exact: true })).toBeVisible();
  await expectBay(page, BAY_7);
  await expect(rowPlay(episodeRow(page, EPISODE_7))).toHaveAttribute("data-state", "paused");
  await expect(rowPlay(episodeRow(page, EPISODE_6))).toHaveAttribute("data-state", "idle");
  const ticket = player.locator(".deck-ticket");
  await expect(ticket).toBeVisible();
  await expect(ticket).toHaveText("Выпуск дослушан");
  const ticketBox = await ticket.boundingBox();
  const barBox = await player.locator(".deck-bar").boundingBox();
  expect(ticketBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (ticketBox === null || barBox === null) throw new Error("Bookmark or bar has no box");
  expect(ticketBox.y).toBeLessThan(barBox.y);
});

test("11. closing the player removes it, focuses main and clears the deck flag", async ({
  page,
}) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const player = deck(page);
  await expect(page.locator("html")).toHaveAttribute("data-deck", "");

  await player.getByRole("button", { name: "Закрыть плеер", exact: true }).click();
  await expect(page.locator(".deck")).toHaveCount(0, { timeout: 5000 });
  await expect(page.getByRole("region", { name: "Плеер" })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.hasAttribute("data-deck")))
    .toBe(false);
  await expect(page.locator("#main")).toBeFocused();
});

test("12. the last link scrolls above the player and 320px has no horizontal scroll", async ({
  page,
}) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const player = deck(page);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const lastLink = page.locator("a").last();
  await expect(lastLink).toBeVisible();
  const linkBox = await lastLink.boundingBox();
  const barBox = await player.locator(".deck-bar").boundingBox();
  expect(linkBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  if (linkBox === null || barBox === null) throw new Error("Link or bar has no box");
  expect(linkBox.y).toBeGreaterThanOrEqual(0);
  expect(linkBox.y + linkBox.height).toBeLessThanOrEqual(barBox.y + 0.5);

  await page.setViewportSize({ width: 320, height: 700 });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const widths = await page.evaluate(() => {
    const bar = document.querySelector(".deck-bar");
    return {
      scroll: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      inner: window.innerWidth,
      deckRight: bar === null ? 0 : bar.getBoundingClientRect().right,
    };
  });
  expect(widths.scroll).toBeLessThanOrEqual(widths.inner);
  expect(widths.body).toBeLessThanOrEqual(widths.inner);
  expect(widths.deckRight).toBeLessThanOrEqual(widths.inner + 0.5);
});

test("13. reduced motion puts the next cassette in the bay within 300 ms", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  await expectBay(page, BAY_7);

  await page.evaluate((expectedTitle) => {
    const state = { elapsed: null as number | null };
    (window as unknown as { __deckNext?: { elapsed: number | null } }).__deckNext = state;
    const button = [...document.querySelectorAll("button")].find(
      (node) => node.getAttribute("aria-label") === "Следующий выпуск",
    );
    if (!(button instanceof HTMLButtonElement)) throw new Error("Next button is missing");
    button.addEventListener(
      "click",
      () => {
        const started = performance.now();
        const check = () => {
          const bay = document.querySelector(".deck-bay");
          const face = bay?.querySelector<HTMLElement>('.tape[data-at="1"] .tape-face');
          if (face !== null && face !== undefined) {
            const title = face.querySelector(".tape-title")?.textContent;
            const shown = getComputedStyle(face).visibility !== "hidden";
            const atRest = getComputedStyle(face).transform === "none";
            if (title === expectedTitle && shown && atRest) {
              state.elapsed = performance.now() - started;
              return;
            }
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      },
      { once: true, capture: true },
    );
  }, EPISODE_6);

  await deck(page).getByRole("button", { name: "Следующий выпуск", exact: true }).click();
  await page.waitForFunction(
    () =>
      (window as unknown as { __deckNext?: { elapsed: number | null } }).__deckNext?.elapsed !==
      null,
    undefined,
    { timeout: 3000 },
  );
  const elapsed = await page.evaluate(
    () =>
      (window as unknown as { __deckNext?: { elapsed: number | null } }).__deckNext?.elapsed ??
      Number.POSITIVE_INFINITY,
  );
  expect(elapsed).toBeLessThanOrEqual(300);
  await expectBay(page, BAY_6);
});

test("14. every target in the player is at least 44 by 44 px", async ({ page, hasTouch }) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const targets = await deck(page).evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("button, select, input[type=range]")]
      // The volume key is not shown in a narrow window.
      .filter((node) => node.checkVisibility())
      .map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          label: node.getAttribute("aria-label") ?? node.getAttribute("name") ?? node.tagName,
          width: rect.width,
          height: rect.height,
        };
      }),
  );
  expect(targets).toHaveLength(hasTouch ? 8 : 9);
  for (const target of targets) {
    // A 44 px target inside a moving layer can measure a tiny bit under 44.
    expect(target.width, `${target.label} width`).toBeGreaterThanOrEqual(43.99);
    expect(target.height, `${target.label} height`).toBeGreaterThanOrEqual(43.99);
  }
});

test("15. starting an episode right after closing keeps the player on screen", async ({ page }) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);

  await page.evaluate(
    (title) =>
      new Promise<void>((resolve, reject) => {
        const close = document.querySelector<HTMLButtonElement>(
          '.deck button[aria-label="Закрыть плеер"]',
        );
        if (close === null) {
          reject(new Error("Close button is missing"));
          return;
        }
        close.click();
        setTimeout(() => {
          try {
            const region = document.querySelector<HTMLElement>(
              'section[aria-labelledby="fresh-heading"]',
            );
            if (region === null) throw new Error("Episode list is missing");
            const row = [...region.querySelectorAll<HTMLLIElement>("li")].find((node) =>
              (node.textContent ?? "").includes(title),
            );
            const button = row?.querySelector<HTMLButtonElement>("button.fresh-play");
            if (button === null || button === undefined) {
              throw new Error("Row play button is missing");
            }
            button.click();
            resolve();
          } catch (error) {
            reject(error);
          }
        }, 120);
      }),
    EPISODE_7,
  );

  await page.waitForTimeout(1500);
  const placed = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>(".deck");
    if (root === null) return null;
    const rect = root.getBoundingClientRect();
    return {
      transform: getComputedStyle(root).transform,
      top: rect.top,
      viewport: window.innerHeight,
    };
  });
  expect(placed).not.toBeNull();
  if (placed === null) throw new Error("The player is missing");
  expect(placed.transform).toBe("none");
  expect(placed.top).toBeGreaterThanOrEqual(0);
  expect(placed.top).toBeLessThan(placed.viewport);
});

test("16. releasing the slider after the next episode does not move the new one", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);

  await expect
    .poll(() =>
      page.evaluate(() => {
        const root = document.querySelector<HTMLElement>(".deck");
        return root === null ? null : getComputedStyle(root).transform;
      }),
    )
    .toBe("none");
  const bar = slider(page);
  const box = await bar.boundingBox();
  if (box === null) throw new Error("Slider has no bounding box");
  const max = Number(await bar.getAttribute("max"));
  const y = box.y + box.height / 2;
  const startX = box.x + 6;
  const targetX = box.x + box.width * 0.75;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(startX + ((targetX - startX) * step) / 12, y, { steps: 1 });
  }
  await expect
    .poll(async () => Math.abs((await readSeconds(page)) - max * 0.75))
    .toBeLessThanOrEqual(6);

  const next = deck(page).getByRole("button", { name: "Следующий выпуск", exact: true });
  await next.evaluate((element) => (element as HTMLButtonElement).click());
  for (let step = 1; step <= 3; step += 1) {
    await page.mouse.move(targetX + (box.width * 0.05 * step) / 3, y, { steps: 1 });
  }
  await page.mouse.up();

  const row = rowPlay(episodeRow(page, EPISODE_6));
  await expect(row).toHaveAttribute("data-state", "playing", { timeout: 8000 });
  await expect.poll(() => readSeconds(page), { timeout: 4000 }).toBeLessThan(15);
});

test("17. the row button pauses a loading episode and says so while it loads", async ({ page }) => {
  let requests = 0;
  let started: (() => void) | null = null;
  let served: (() => void) | null = null;
  const requestStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  const firstServed = new Promise<void>((resolve) => {
    served = resolve;
  });
  await page.route(AUDIO_ROUTE, async (route) => {
    requests += 1;
    if (requests === 1) {
      started?.();
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    try {
      await route.fulfill({
        status: 200,
        headers: {
          "content-type": "audio/wav",
          "accept-ranges": "bytes",
          "content-length": String(LONG_WAV.length),
        },
        body: LONG_WAV,
      });
    } catch {
      // The test can end while the delayed answer is still on its way.
    } finally {
      if (requests === 1) served?.();
    }
  });
  await openPodcast(page);
  const button = rowPlay(episodeRow(page, EPISODE_7));
  await button.click();
  await expect(deck(page)).toBeVisible();
  await expect(button).toHaveAttribute("data-state", "loading");
  await requestStarted;
  await expect(button).toHaveAttribute("aria-label", `Пауза: ${EPISODE_7}`, { timeout: 1000 });
  await button.click();
  await expect(button).toHaveAttribute("data-state", "paused");
  await expect(button).toHaveAttribute("aria-label", `Слушать: ${EPISODE_7}`);
  await firstServed;
  await expect(button).toHaveAttribute("data-state", "paused");
  await expect(button).toHaveAttribute("aria-label", `Слушать: ${EPISODE_7}`);
});

test("18. the player on its way out keeps what it showed", async ({ page }) => {
  await serveAudio(page);
  await openPodcast(page);
  await startEpisode(page, EPISODE_7);
  const player = deck(page);
  await player.getByRole("button", { name: "Вперёд на 30 секунд", exact: true }).click();
  await expect(player.getByRole("slider")).toHaveValue(/^3\d$/);

  const seen = await page.evaluate(async () => {
    const read = () => ({
      play: document.querySelector(".deck .play")?.getAttribute("aria-label"),
      length: document.querySelector<HTMLInputElement>(".deck-clock input")?.max,
      back:
        (document.querySelector<HTMLInputElement>(".deck-clock input")?.valueAsNumber ?? 0) >= 30,
    });
    const before = read();
    document.querySelector<HTMLButtonElement>('.deck button[aria-label="Закрыть плеер"]')?.click();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return { before, leaving: read() };
  });
  expect(seen.before.play).toBe("Пауза");
  expect(seen.leaving).toEqual(seen.before);
  await expect(page.locator(".deck")).toHaveCount(0, { timeout: 5000 });
});
