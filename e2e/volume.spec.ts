import { expect, type Locator, type Page, test } from "@playwright/test";

const PODCAST = "/item/podkast-o-mashinnom-obuchenii";
const EPISODE = "Тестовый выпуск 7";
const AUDIO_ROUTE = "https://example.org/e2e/audio-*.wav";

/** Two minutes of quiet mono 8-bit PCM. */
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
  buffer.fill(128, 44);
  return buffer;
}

const LONG_WAV = makeLongWav();

declare global {
  interface Window {
    __audio?: HTMLMediaElement;
  }
}

async function prepare(page: Page): Promise<void> {
  // The player keeps its audio outside the page, so the test catches it on play.
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      window.__audio = this;
      return play.call(this);
    };
  });
  await page.route(AUDIO_ROUTE, (route) =>
    route.fulfill({
      status: 200,
      headers: { "content-type": "audio/wav", "content-length": String(LONG_WAV.length) },
      body: LONG_WAV,
    }),
  );
}

function deck(page: Page): Locator {
  return page.getByRole("region", { name: "Плеер" });
}

function soundKey(page: Page): Locator {
  return deck(page).getByRole("button", { name: "Звук", exact: true });
}

function volume(page: Page): Locator {
  return deck(page).getByRole("slider", { name: "Громкость", exact: true });
}

async function start(page: Page): Promise<void> {
  await page.goto(PODCAST);
  const button = page
    .getByRole("region", { name: "Свежие выпуски" })
    .getByRole("listitem")
    .filter({ hasText: EPISODE })
    .locator("button.fresh-play");
  await expect(async () => {
    await button.click();
    await expect(deck(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
}

function audioVolume(page: Page): Promise<number | undefined> {
  return page.evaluate(() => window.__audio?.volume);
}

test.describe("desktop", () => {
  test.skip(({ hasTouch }) => hasTouch, "The volume key is for a window with a mouse");

  test("the key opens a slider that changes the sound and is remembered", async ({ page }) => {
    await prepare(page);
    await start(page);
    const key = soundKey(page);
    await expect(key).toHaveAttribute("aria-expanded", "false");
    await expect(volume(page)).toBeHidden();

    await key.click();
    await expect(key).toHaveAttribute("aria-expanded", "true");
    await expect(volume(page)).toBeFocused();
    await expect(volume(page)).toHaveValue("100");
    for (let step = 0; step < 4; step += 1) await page.keyboard.press("ArrowLeft");
    await expect(volume(page)).toHaveValue("80");
    await expect(volume(page)).toHaveAttribute("aria-valuetext", "80%");
    await expect.poll(() => audioVolume(page)).toBe(0.8);

    await page.keyboard.press("Escape");
    await expect(volume(page)).toBeHidden();
    await expect(key).toBeFocused();

    await page.reload();
    await start(page);
    await expect.poll(() => audioVolume(page)).toBe(0.8);
  });

  test("the panel closes on a second press, a press outside and on leaving it", async ({
    page,
  }) => {
    await prepare(page);
    await start(page);
    const key = soundKey(page);

    await key.click();
    await expect(volume(page)).toBeVisible();
    await key.click();
    await expect(volume(page)).toBeHidden();

    await key.click();
    await page.mouse.click(5, 300);
    await expect(volume(page)).toBeHidden();

    await key.click();
    await expect(volume(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(volume(page)).toBeHidden();
  });

  test("the slider is dragged with the mouse, its targets are 44 px", async ({ page }) => {
    await prepare(page);
    await start(page);
    await soundKey(page).click();
    const keyBox = await soundKey(page).boundingBox();
    const box = await volume(page).boundingBox();
    expect(keyBox?.width).toBeGreaterThanOrEqual(44);
    expect(keyBox?.height).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(120);
    if (box === null) throw new Error("No slider box");
    await page.mouse.click(box.x + 2, box.y + box.height / 2);
    await expect(volume(page)).toHaveValue("0");
    await expect.poll(() => audioVolume(page)).toBe(0);
  });

  for (const width of [741, 861, 874, 1101]) {
    test(`at ${width} px the keys and the panel stay inside the window`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await prepare(page);
      await start(page);
      await soundKey(page).click();
      await expect(volume(page)).toBeVisible();
      const sizes = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll(".deck .dk, .deck input, .deck-side button")]
          .map((node) => node.getBoundingClientRect())
          .filter((box) => box.width > 0);
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          left: Math.min(...boxes.map((box) => box.left)),
          right: Math.max(...boxes.map((box) => box.right)) - window.innerWidth,
          window: document.querySelector(".deck-window")?.getBoundingClientRect().width ?? 0,
        };
      });
      expect(sizes.overflow).toBeLessThanOrEqual(0);
      expect(sizes.left).toBeGreaterThanOrEqual(0);
      expect(sizes.right).toBeLessThanOrEqual(0);
      expect(sizes.window).toBeGreaterThanOrEqual(240);
    });
  }

  test("a narrow window has no volume key", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(page);
    await start(page);
    await expect(deck(page).getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
    await expect(soundKey(page)).toBeHidden();
  });

  test("a browser that keeps the volume to itself has no volume key", async ({ page }) => {
    await prepare(page);
    await page.addInitScript(() => {
      Object.defineProperty(HTMLMediaElement.prototype, "volume", {
        configurable: true,
        get: () => 1,
        set: () => {},
      });
    });
    await start(page);
    await expect(deck(page).getByRole("button", { name: "Скорость" })).toHaveCount(0);
    await expect(deck(page).getByRole("combobox", { name: "Скорость" })).toBeVisible();
    await expect(soundKey(page)).toHaveCount(0);
  });
});
