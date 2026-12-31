import { expect, type Page, test } from "@playwright/test";

const PODCAST = "/item/podkast-o-mashinnom-obuchenii";
const EPISODE_7 = "Тестовый выпуск 7";
const EPISODE_6 = "Тестовый выпуск 6";
const EPISODE_5 = "Тестовый выпуск 5";
const AUDIO_ROUTE = "https://example.org/e2e/audio-*.wav";
const DESKTOP_ONLY = "Mouse and keyboard tests only run in the desktop project";

/** Three seconds of quiet mono PCM: enough for the audio element to report playing. */
function makeWav(): Buffer {
  const rate = 8000;
  const samples = rate * 3;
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

interface AudioOptions {
  /** One address answers 500 while this returns true. */
  broken?: { url: string; isBroken: () => boolean };
}

async function serveAudio(page: Page, options: AudioOptions = {}): Promise<void> {
  const body = makeWav();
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

function episodeRow(page: Page, title: string) {
  const section = page.getByRole("region", { name: "Свежие выпуски" });
  return section.getByRole("listitem").filter({ hasText: title });
}

test("play button starts an episode, a second press pauses it", async ({ page }) => {
  await serveAudio(page);
  await page.goto(PODCAST);
  const row = episodeRow(page, EPISODE_7);
  const button = row.locator("button.fresh-play");
  await expect(button).toHaveAttribute("aria-label", `Слушать: ${EPISODE_7}`);
  await expect(row).not.toHaveAttribute("aria-current", "true");

  await button.click();
  await expect(button).toHaveAttribute("aria-label", `Пауза: ${EPISODE_7}`);
  await expect(button).toHaveAttribute("data-state", "playing");
  await expect(row).toHaveAttribute("aria-current", "true");

  await button.click();
  await expect(button).toHaveAttribute("aria-label", `Слушать: ${EPISODE_7}`);
  await expect(button).toHaveAttribute("data-state", "paused");
  await expect(row).toHaveAttribute("aria-current", "true");
});

test("pressing another episode switches playback to it", async ({ page }) => {
  await serveAudio(page);
  await page.goto(PODCAST);
  const first = episodeRow(page, EPISODE_7);
  const second = episodeRow(page, EPISODE_6);
  const firstButton = first.locator("button.fresh-play");
  const secondButton = second.locator("button.fresh-play");

  await firstButton.click();
  await expect(firstButton).toHaveAttribute("aria-label", `Пауза: ${EPISODE_7}`);
  await expect(first).toHaveAttribute("aria-current", "true");

  await secondButton.click();
  await expect(secondButton).toHaveAttribute("aria-label", `Пауза: ${EPISODE_6}`);
  await expect(second).toHaveAttribute("aria-current", "true");
  await expect(firstButton).toHaveAttribute("aria-label", `Слушать: ${EPISODE_7}`);
  await expect(firstButton).toHaveAttribute("data-state", "idle");
  await expect(first).not.toHaveAttribute("aria-current", "true");
});

test("an episode without audio has no button and stays aligned", async ({ page }) => {
  await serveAudio(page);
  await page.goto(PODCAST);
  const withAudio = episodeRow(page, EPISODE_7);
  const withoutAudio = episodeRow(page, EPISODE_5);
  await expect(withoutAudio).toBeVisible();
  await expect(withoutAudio.getByRole("button")).toHaveCount(0);
  await expect(withoutAudio.getByRole("link")).toBeVisible();

  const button = withAudio.locator("button.fresh-play");
  const buttonBox = await button.boundingBox();
  expect(buttonBox).not.toBeNull();
  expect(buttonBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(buttonBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  const audioLink = await withAudio.getByRole("link").boundingBox();
  const plainLink = await withoutAudio.getByRole("link").boundingBox();
  expect(audioLink).not.toBeNull();
  expect(plainLink).not.toBeNull();
  expect(Math.abs((audioLink?.x ?? 0) - (plainLink?.x ?? 0))).toBeLessThanOrEqual(1);
});

test("a source that fails returns the button to Слушать and starts again", async ({ page }) => {
  let broken = true;
  await serveAudio(page, {
    broken: { url: "https://example.org/e2e/audio-6.wav", isBroken: () => broken },
  });
  await page.goto(PODCAST);
  const row = episodeRow(page, EPISODE_6);
  const button = row.locator("button.fresh-play");

  await button.click();
  await expect(button).toHaveAttribute("data-state", "failed");
  await expect(button).toHaveAttribute("aria-label", `Слушать: ${EPISODE_6}`);

  broken = false;
  await button.click();
  await expect(button).toHaveAttribute("aria-label", `Пауза: ${EPISODE_6}`);
  await expect(button).toHaveAttribute("data-state", "playing");
});

test("keyboard: Tab reaches the play button and Space starts the episode", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await serveAudio(page);
  await page.goto(PODCAST);
  await waitForHydration(page);
  const row = episodeRow(page, EPISODE_7);
  const button = row.locator("button.fresh-play");

  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  let reached = false;
  for (let step = 0; step < 100; step += 1) {
    await page.keyboard.press("Tab");
    reached = await button.evaluate((node) => node === document.activeElement);
    if (reached) break;
  }
  expect(reached).toBe(true);
  await expect(button).toBeFocused();

  await page.keyboard.press("Space");
  await expect(button).toHaveAttribute("aria-label", `Пауза: ${EPISODE_7}`);
  await expect(button).toHaveAttribute("data-state", "playing");
});
