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

/** Degrees the drawn needle leans from upright. */
function lean(page: Page): Promise<number> {
  return page
    .locator(".vol-panel .hand")
    .evaluate((node) =>
      Number(/rotate\(([-\d.]+)/.exec(node.getAttribute("transform") ?? "")?.[1]),
    );
}

function panelVisibility(page: Page): Promise<string> {
  return page.locator(".vol-panel").evaluate((node) => getComputedStyle(node).visibility);
}

const FULL = (Math.asin(90 / 122) * 180) / Math.PI;

async function openAt(page: Page): Promise<void> {
  await prepare(page);
  await start(page);
  await soundKey(page).click();
  await expect(volume(page)).toBeFocused();
}

test.describe("the level meter", () => {
  test.skip(({ hasTouch }) => hasTouch, "The volume key is for a window with a mouse");

  test("the needle and the readout follow the level", async ({ page }) => {
    await openAt(page);
    const readout = page.locator(".vol-panel .num");
    await expect(readout).toHaveText("100%");
    await expect.poll(() => lean(page)).toBeCloseTo(FULL, 1);
    await page.keyboard.press("Home");
    await expect(readout).toHaveText("0%");
    await expect(page.locator(".vol-panel")).toHaveClass(/\bmute\b/);
    await expect.poll(() => lean(page)).toBeCloseTo(-FULL, 1);
    for (let step = 0; step < 10; step += 1) await page.keyboard.press("ArrowRight");
    await expect(readout).toHaveText("50%");
    await expect(page.locator(".vol-panel")).not.toHaveClass(/\bmute\b/);
    await expect.poll(() => lean(page)).toBeCloseTo(0, 1);
  });

  test("the needle follows the pointer between steps and settles on a step", async ({ page }) => {
    await openAt(page);
    await expect.poll(() => lean(page)).toBeCloseTo(FULL, 1);
    const box = await volume(page).boundingBox();
    if (box === null) throw new Error("No slider box");
    const y = box.y + box.height / 2;
    // The ends of the level sit 14 px inside the slider: this is 52.5 %, between two steps.
    const between = box.x + 14 + (box.width - 28) * 0.525;
    await page.mouse.move(box.x + box.width - 14, y);
    await page.mouse.down();
    await page.mouse.move(between, y, { steps: 5 });
    const held = (Math.asin((0.025 * 180) / 122) * 180) / Math.PI;
    await expect.poll(() => lean(page)).toBeCloseTo(held, 0);
    await page.mouse.up();
    const value = Number(await volume(page).inputValue());
    expect(value % 5).toBe(0);
    const settled = (Math.asin(((value / 100 - 0.5) * 180) / 122) * 180) / Math.PI;
    await expect.poll(() => lean(page)).toBeCloseTo(settled, 1);
  });

  test("the panel leaves gradually and cannot be used while leaving", async ({ page }) => {
    await openAt(page);
    expect(await panelVisibility(page)).toBe("visible");
    const leaving = await page.evaluate(
      () =>
        new Promise<{ visibility: string; inert: boolean }>((resolve) => {
          const panel = document.querySelector<HTMLElement>(".vol-panel");
          document
            .querySelector('.vol-panel input[type="range"]')
            ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          setTimeout(() => {
            resolve({
              visibility: panel ? getComputedStyle(panel).visibility : "gone",
              inert: panel?.inert ?? false,
            });
          }, 60);
        }),
    );
    expect(leaving).toEqual({ visibility: "visible", inert: true });
    await expect.poll(() => panelVisibility(page)).toBe("hidden");
  });

  test("with reduced motion everything changes at once", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openAt(page);
    await page.keyboard.press("Home");
    const angle = await lean(page);
    expect(angle).toBeCloseTo(-FULL, 1);
    const duration = await page
      .locator(".vol-panel")
      .evaluate((node) => getComputedStyle(node).transitionDuration);
    expect(duration.split(", ").every((part) => part === "0s")).toBe(true);
  });
});
