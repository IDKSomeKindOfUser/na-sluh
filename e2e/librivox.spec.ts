import { expect, type Locator, type Page, test } from "@playwright/test";

const BOOK = "/item/ohota-na-elektroovets";
const BOOK_URL = "https://librivox.org/e2e-test-book/";
const AUDIO_ROUTE = "https://example.org/e2e/audio-*.wav";

/** Quiet mono PCM of the given length: enough for the audio element to play and end. */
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

const SHORT_WAV = makeWav(3);
const LONG_WAV = makeWav(120);

async function serveAudio(page: Page, body: Buffer): Promise<void> {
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

function block(page: Page): Locator {
  return page.getByRole("region", { name: "Слушать здесь" });
}

function mainButton(page: Page): Locator {
  return page.locator("main .actions button.book-go");
}

function chapterRow(page: Page, title: string): Locator {
  return block(page).getByRole("listitem").filter({ hasText: title });
}

function deck(page: Page): Locator {
  return page.getByRole("region", { name: "Плеер" });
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

test("book block: collapsed chapter list, chapter 1 starts and the main button pauses it", async ({
  page,
}) => {
  await serveAudio(page, LONG_WAV);
  await page.goto(BOOK);
  await waitForHydration(page);

  const section = block(page);
  await expect(section).toBeVisible();
  const button = mainButton(page);
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-label", "Слушать здесь");

  const details = section.locator("details.book-chapters");
  await expect(details.locator("summary")).toHaveText("Главы: 3");
  expect(await details.evaluate((node) => (node as HTMLDetailsElement).open)).toBe(false);
  await expect(section.getByText("1. Начало", { exact: true })).toBeHidden();

  await expect(section).toContainText("Читает Тестовый чтец.");
  await expect(section).toContainText("Запись LibriVox, общественное достояние");
  const source = section.getByRole("link", { name: /LibriVox/ });
  await expect(source).toHaveAttribute("href", BOOK_URL);
  await expect(source).toHaveAttribute("target", "_blank");

  const buttonBox = await button.boundingBox();
  expect(buttonBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  const summaryBox = await details.locator("summary").boundingBox();
  expect(summaryBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  await details.locator("summary").click();
  await expect(details).toHaveAttribute("open", "");
  const rows = section.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(section.getByText("1. Начало", { exact: true })).toBeVisible();
  await expect(section.getByText("2. Середина", { exact: true })).toBeVisible();
  await expect(section.getByText("3. Конец", { exact: true })).toBeVisible();
  await expect(section.getByText("10 мин", { exact: true })).toBeVisible();
  await expect(section.getByText("20 мин", { exact: true })).toBeVisible();
  await expect(section.getByText("3 мин", { exact: true })).toBeVisible();

  const firstButtonBox = await chapterRow(page, "Начало")
    .locator("button.fresh-play")
    .boundingBox();
  expect(firstButtonBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(firstButtonBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  await button.click();
  await expect(button).toHaveAttribute("aria-label", "Пауза: Начало");
  await expect(button).toHaveAttribute("data-state", "playing");
  const firstPlay = chapterRow(page, "Начало").locator("button.fresh-play");
  await expect(firstPlay).toHaveAttribute("aria-label", "Пауза: Начало");
  await expect(firstPlay).toHaveAttribute("data-state", "playing");
  const secondPlay = chapterRow(page, "Середина").locator("button.fresh-play");
  await expect(secondPlay).toHaveAttribute("aria-label", "Слушать: Середина");

  await button.click();
  await expect(button).toHaveAttribute("aria-label", "Продолжить: Начало");
  await expect(button).toHaveAttribute("data-state", "paused");
  await expect(firstPlay).toHaveAttribute("aria-label", "Слушать: Начало");
  await expect(firstPlay).toHaveAttribute("data-state", "paused");
});

test("book block: resume after reload starts the saved chapter from the saved place", async ({
  page,
}) => {
  await serveAudio(page, LONG_WAV);
  await page.goto(BOOK);
  await waitForHydration(page);

  const button = mainButton(page);
  await expect(button).toHaveAttribute("aria-label", "Слушать здесь");
  await button.click();
  await expect(button).toHaveAttribute("data-state", "playing");
  await expect(deck(page)).toBeVisible();
  await expect
    .poll(async () => {
      const max = Number(await slider(page).getAttribute("max"));
      return max >= 119 && max <= 120;
    })
    .toBe(true);

  await slider(page).focus();
  await page.keyboard.press("PageUp");
  await expect.poll(() => readSeconds(page)).toBeGreaterThanOrEqual(55);

  await button.click();
  await expect(button).toHaveAttribute("data-state", "paused");

  await page.reload();
  await waitForHydration(page);
  const continueButton = mainButton(page);
  await expect(continueButton).toHaveAttribute("aria-label", "Продолжить: Начало");
  await expect(continueButton).toContainText("Продолжить");
  await expect(continueButton).toContainText("Начало");
  await expect(block(page)).not.toContainText("Слушать здесь");

  await continueButton.click();
  await expect(continueButton).toHaveAttribute("data-state", "playing");
  await expect(deck(page)).toBeVisible();
  await expect.poll(() => readSeconds(page), { timeout: 8000 }).toBeGreaterThanOrEqual(50);
  expect(await readSeconds(page)).toBeLessThan(90);
});

test("book block: the next chapter starts when the current one ends", async ({ page }) => {
  await serveAudio(page, SHORT_WAV);
  await page.goto(BOOK);
  await waitForHydration(page);

  const section = block(page);
  await section.locator("summary").click();
  const button = mainButton(page);
  await expect(button).toHaveAttribute("aria-label", "Слушать здесь");
  await button.click();
  await expect(button).toHaveAttribute("aria-label", "Пауза: Начало");

  const firstPlay = chapterRow(page, "Начало").locator("button.fresh-play");
  const secondPlay = chapterRow(page, "Середина").locator("button.fresh-play");
  await expect(firstPlay).toHaveAttribute("data-state", "playing");
  await expect(secondPlay).toHaveAttribute("data-state", "playing", { timeout: 10000 });
  await expect(firstPlay).toHaveAttribute("data-state", "idle");
  await expect(button).toHaveAttribute("aria-label", "Пауза: Середина");
});
