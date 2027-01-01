import { expect, type Locator, type Page, test } from "@playwright/test";

const PODCAST = "/item/podkast-o-mashinnom-obuchenii";
const LIBRIVOX_BOOK = "/item/ohota-na-elektroovets";
const VIDEO_BOOK = "/item/piknik-na-obochine";
const PLAIN_RECORD = "/item/generativnye-neyroseti";
const BOOK_URL = "https://librivox.org/e2e-test-book/";
const WATCH_URL = "https://www.youtube.com/watch?v=e2eVideo001";
const AUDIO_ROUTE = "https://example.org/e2e/audio-*.wav";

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

async function serveAudio(page: Page): Promise<void> {
  const body = makeWav();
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

function cards(page: Page): Locator {
  return page.getByRole("link").and(page.locator(".patch .block"));
}

function cardByHref(page: Page, href: string): Locator {
  return page.locator(`.patch .block[href="${href}"]`);
}

function mainButton(page: Page): Locator {
  return page.locator("main .actions button.book-go");
}

function freshRow(page: Page, title: string): Locator {
  return page
    .getByRole("region", { name: "Свежие выпуски" })
    .getByRole("listitem")
    .filter({ hasText: title });
}

test("playable cards carry the mark and its words are in the link name", async ({ page }) => {
  await page.goto("/catalog?here=1");
  await waitForHydration(page);
  const all = cards(page);
  const count = await all.count();
  expect(count).toBeGreaterThan(0);
  for (const card of await all.all()) {
    await expect(card.locator(".cue")).toBeVisible();
  }
  await expect(cardByHref(page, "/item/piknik-na-obochine")).toHaveCount(0);

  const podcast = cardByHref(page, `/${PODCAST.slice(1)}`);
  await expect(podcast.locator(".cue")).toContainText("Слушать выпуски здесь");
  await expect(podcast).toHaveAccessibleName(/Слушать выпуски здесь/);
  await expect(podcast.locator(".cue .i-play")).toBeVisible();

  const book = cardByHref(page, `/${LIBRIVOX_BOOK.slice(1)}`);
  await expect(book.locator(".cue")).toContainText("Слушать здесь");
  await expect(book).toHaveAccessibleName(/Слушать здесь/);

  await page.goto(`/catalog?q=${encodeURIComponent("Генеративные нейросети")}`);
  const plain = page.locator(".patch .block").first();
  await expect(plain).toBeVisible();
  await expect(plain.locator(".cue")).toContainText("На YouTube");
  await expect(plain.locator(".cue .i-out")).toBeVisible();

  await page.goto("/en/catalog?here=1");
  await expect(page.getByRole("button", { name: "Can listen here" })).toBeVisible();
  const enPodcast = cardByHref(page, `/en${PODCAST}`);
  await expect(enPodcast.locator(".cue")).toContainText("Listen to episodes here");
  await expect(enPodcast).toHaveAccessibleName(/Listen to episodes here/);
  const enBook = cardByHref(page, `/en${LIBRIVOX_BOOK}`);
  await expect(enBook.locator(".cue")).toContainText("Listen here");
  await expect(enBook).toHaveAccessibleName(/Listen here/);
});

test("catalogue filter asks the server for playable records and resets with others", async ({
  page,
}) => {
  await page.goto("/catalog");
  await waitForHydration(page);
  const button = page.getByRole("button", { name: "Можно слушать здесь" });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  const allCount = await cards(page).count();
  expect(allCount).toBeGreaterThan(0);

  await button.click();
  await expect(page).toHaveURL(/\/catalog\?here=1$/);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const hereCards = cards(page);
  await expect.poll(async () => hereCards.count()).toBeLessThan(allCount);
  for (const card of await hereCards.all()) {
    await expect(card.locator(".cue")).toBeVisible();
  }
  await expect(page.getByRole("status")).toHaveText(`Найдено · ${await hereCards.count()}`);

  const direct = await page.goto("/catalog?here=1");
  expect(direct?.status()).toBe(200);
  await expect(page.getByRole("button", { name: "Можно слушать здесь" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.goto("/catalog?here=1");
  await waitForHydration(page);
  await page.getByRole("link", { name: "Сбросить фильтры" }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByRole("button", { name: "Можно слушать здесь" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the playable filter renders its pressed state and matching cards from the address", async ({
    page,
  }) => {
    await page.goto("/catalog?here=1");
    const button = page.getByRole("button", { name: "Можно слушать здесь" });
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const list = cards(page);
    await expect(list.first()).toBeVisible();
    const count = await list.count();
    expect(count).toBeGreaterThan(0);
    await expect(page.getByRole("status")).toHaveText(`Найдено · ${count}`);
    for (const card of await list.all()) {
      await expect(card.locator(".cue")).toBeVisible();
    }
    await expect(page.getByRole("link", { name: "Сбросить фильтры" })).toHaveAttribute(
      "href",
      "/catalog",
    );
  });
});

test("LibriVox record: the title button plays, one button only, chapters and source stay", async ({
  page,
}) => {
  await serveAudio(page);
  await page.goto(LIBRIVOX_BOOK);
  await waitForHydration(page);
  const button = mainButton(page);
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-label", "Слушать здесь");
  await expect(button.locator(".i-play")).toBeVisible();
  await expect(page.locator(".book-listen button.book-go")).toHaveCount(0);
  await expect(page.locator(".book-listen .book-chapters summary")).toHaveText("Главы: 3");
  const source = page.locator(".book-listen .book-note a");
  await expect(source).toHaveAttribute("href", BOOK_URL);
  await expect(source).toHaveAttribute("target", "_blank");
  const secondary = page.locator("main .actions a.source");
  await expect(secondary).toBeVisible();
  await expect(secondary).toContainText("Открыть на");
  await expect(secondary).toHaveAttribute("target", "_blank");

  await button.click();
  await expect(button).toHaveAttribute("aria-label", "Пауза: Начало");
  await expect(button).toHaveAttribute("data-state", "playing");
  const firstChapter = page
    .locator(".book-listen .book-chapter")
    .filter({ hasText: "Начало" })
    .locator("button.fresh-play");
  await expect(firstChapter).toHaveAttribute("data-state", "playing");
});

test("podcast record: the title button plays the newest episode with audio", async ({ page }) => {
  await serveAudio(page);
  await page.goto(PODCAST);
  await waitForHydration(page);
  const button = mainButton(page);
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-label", "Слушать здесь");
  await expect(page.locator("main .actions a.source")).toBeVisible();
  await expect(page.locator(".book-listen button.book-go")).toHaveCount(0);

  await button.click();
  await expect(button).toHaveAttribute("aria-label", "Пауза");
  await expect(button).toHaveAttribute("data-state", "playing");
  await expect(page.getByRole("region", { name: "Плеер", exact: true })).toBeVisible();
  const newest = freshRow(page, "Тестовый выпуск 7");
  await expect(newest.locator("button.fresh-play")).toHaveAttribute("data-state", "playing");
  await expect(
    page.getByRole("region", { name: "Свежие выпуски" }).getByRole("listitem"),
  ).toHaveCount(5);
});

test("YouTube record is not playable here: the link opens YouTube and no player is embedded", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/youtube\.com|youtube-nocookie\.com/i.test(request.url())) requests.push(request.url());
  });
  await page.goto(VIDEO_BOOK);
  await waitForHydration(page);
  await expect(page.locator("main .actions button.book-go")).toHaveCount(0);
  const link = page.locator("main .actions a.action");
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", WATCH_URL);
  await expect(link).toHaveAccessibleName(/Слушать на YouTube/);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /\bnoopener\b/);
  await expect(link.locator(".i-out")).toBeVisible();
  await expect(page.locator("main .video-note")).toContainText("АРДИС");
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("record without listening on the site keeps the old external button", async ({ page }) => {
  await page.goto(PLAIN_RECORD);
  await waitForHydration(page);
  const action = page.locator("main .actions a.action");
  await expect(action).toBeVisible();
  await expect(action).toHaveAccessibleName(/^(Открыть|Слушать|Искать)/);
  await expect(action).toHaveAttribute("target", "_blank");
  await expect(page.locator("main .actions button.book-go")).toHaveCount(0);
  await expect(page.locator("main .actions a.source")).toHaveCount(0);
});

test("home pick of a playable record opens the record page instead of an external site", async ({
  page,
}) => {
  await page.goto("/?do=work&time=120&pick=ohota-na-elektroovets");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Охота на электроовец");
  const action = page.locator("main .actions a.action");
  await expect(action).toHaveAccessibleName("Слушать здесь");
  await expect(action).toHaveAttribute("href", LIBRIVOX_BOOK);
  await expect(action).not.toHaveAttribute("target", "_blank");
  await expect(action.locator(".i-play")).toBeVisible();

  await page.goto("/?do=work&time=60&pick=generativnye-neyroseti");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Генеративные нейросети");
  const external = page.locator("main .actions a.action");
  await expect(external).toHaveAccessibleName(/^(Слушать|Открыть|Искать)/);
  await expect(external).toHaveAttribute("target", "_blank");

  await page.goto("/?do=clean&time=120&pick=piknik-na-obochine");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Пикник на обочине");
  const youtubePick = page.locator("main .actions a.action");
  await expect(youtubePick).toHaveAccessibleName(/^(Слушать|Открыть|Искать)/);
  await expect(youtubePick).toHaveAttribute("target", "_blank");
  await expect(youtubePick).not.toHaveAttribute("href", VIDEO_BOOK);
});
