import { expect, type Page, test } from "@playwright/test";

interface FlickWatch {
  started: number;
  ended: number;
  max: number;
  overflow: number;
}

async function watchFlick(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state: FlickWatch = { started: 0, ended: 0, max: 0, overflow: 0 };
    (window as unknown as { __flick?: FlickWatch }).__flick = state;
    const check = () => {
      const count = document.querySelectorAll(".shuffle-stack").length;
      state.max = Math.max(state.max, count);
      const now = performance.now();
      if (count > 0 && state.started === 0) state.started = now;
      if (count === 0 && state.started > 0 && state.ended === 0) state.ended = now;
      state.overflow = Math.max(
        state.overflow,
        document.documentElement.scrollWidth - window.innerWidth,
      );
    };
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true });
    const frame = () => {
      check();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

async function readFlick(page: Page): Promise<FlickWatch> {
  return page.evaluate(
    () =>
      (window as unknown as { __flick?: FlickWatch }).__flick ?? {
        started: 0,
        ended: 0,
        max: 0,
        overflow: 0,
      },
  );
}

async function coverOf(
  page: Page,
): Promise<{ kind: "image" | "drawn" | "none"; src: string | null }> {
  return page.evaluate(() => {
    const art = document.querySelector("main .feature .art");
    const img = art?.querySelector("img");
    return {
      kind: img ? "image" : art?.querySelector("svg.missing") ? "drawn" : "none",
      src: img?.getAttribute("src") ?? null,
    };
  });
}

test.afterEach(async ({ page }) => {
  const errors = (await page.consoleMessages())
    .filter((message) => message.type() === "error")
    .map((message) => message.text());
  expect(errors).toEqual([]);
});

test("Другое shows the stack over the cover and removes it on the new record", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.clock.runFor(2000);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await watchFlick(page);
  const heading = page.getByRole("heading", { level: 1 });
  const oldTitle = await heading.innerText();
  const button = page.getByRole("button", { name: "Другое", exact: true });
  const stack = page.locator(".shuffle-stack");

  await button.click();
  await page.clock.runFor(100);
  await expect(stack).toHaveCount(1);
  const during = await stack.evaluate((el) => {
    const art = el.closest("main .feature")?.querySelector(".art");
    const box = el.getBoundingClientRect();
    const artBox = art?.getBoundingClientRect();
    return {
      insideArt: el.closest(".art") !== null,
      insideFeature: el.closest("main .feature") !== null,
      hidden: el.getAttribute("aria-hidden"),
      pointer: getComputedStyle(el).pointerEvents,
      sleeves: el.querySelectorAll(".sleeve").length,
      centreShift:
        artBox === undefined
          ? null
          : [
              box.left + box.width / 2 - (artBox.left + artBox.width / 2),
              box.top + box.height / 2 - (artBox.top + artBox.height / 2),
            ],
    };
  });
  expect(during.insideArt).toBe(false);
  expect(during.insideFeature).toBe(true);
  expect(during.hidden).toBe("true");
  expect(during.pointer).toBe("none");
  expect(during.sleeves).toBeGreaterThanOrEqual(3);
  expect(during.centreShift).not.toBeNull();
  expect(Math.abs(during.centreShift?.[0] ?? 99)).toBeLessThan(1);
  expect(Math.abs(during.centreShift?.[1] ?? 99)).toBeLessThan(1);

  await expect(heading).not.toHaveText(oldTitle);
  const shownCover = await coverOf(page);
  if (shownCover.kind === "image" && shownCover.src !== null) {
    await expect(stack.locator(`.sleeve img[src="${shownCover.src}"]`)).not.toHaveCount(0);
  } else {
    await expect(stack.locator(".sleeve svg.missing")).not.toHaveCount(0);
  }

  await page.clock.runFor(3000);
  await expect(stack).toHaveCount(0);
  const flick = await readFlick(page);
  expect(flick.started).toBeGreaterThan(0);
  expect(flick.ended).toBeGreaterThan(flick.started);
  expect(flick.ended - flick.started).toBeLessThanOrEqual(900);
  expect(flick.max).toBe(1);
  expect(flick.overflow).toBeLessThanOrEqual(0);

  const box = await page.locator("main .feature .art").boundingBox();
  expect(box).not.toBeNull();
  expect((box?.x ?? 0) >= 0).toBe(true);
  expect(
    (box?.x ?? 0) + (box?.width ?? 0) <= (await page.evaluate(() => window.innerWidth)) + 1,
  ).toBe(true);
  expect(await coverOf(page)).toEqual(shownCover);
  expect(await page.locator("main .feature .sleeve").count()).toBe(1);
  expect(await page.locator(".shuffle-stack .sleeve").count()).toBe(0);
});

test("three quick presses leave one stack and no extra nodes", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await watchFlick(page);
  const expected = await page
    .locator(".shuffle-pool [data-shuffle-slug]")
    .nth(3)
    .getAttribute("data-shuffle-slug");
  expect(expected).not.toBeNull();
  const oldTitle = await page.getByRole("heading", { level: 1 }).innerText();

  const button = page.locator("button.another");
  await button.evaluate((el: HTMLElement) => {
    el.click();
    el.click();
    el.click();
  });
  await expect(page.locator(".shuffle-stack")).toHaveCount(1);
  await expect(page.locator(".shuffle-stack")).toHaveCount(0, { timeout: 3000 });
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(oldTitle);
  await expect(page.locator("main .feature h1 a")).toHaveAttribute(
    "href",
    `/item/${expected ?? ""}`,
  );

  const flick = await readFlick(page);
  expect(flick.max).toBe(1);
  expect(flick.overflow).toBeLessThanOrEqual(0);
  expect(await page.locator(".shuffle-stack").count()).toBe(0);
  expect(await page.locator(".shuffle-stack .sleeve").count()).toBe(0);
  expect(await page.locator("main .feature .sleeve").count()).toBe(1);
  const finalCover = await coverOf(page);
  expect(finalCover.kind).not.toBe("none");
  if (finalCover.kind === "image") {
    const loaded = await page
      .locator("main .feature .art img")
      .evaluate((img: HTMLImageElement) => ({
        complete: img.complete,
        width: img.naturalWidth,
      }));
    expect(loaded.complete).toBe(true);
    expect(loaded.width).toBeGreaterThan(0);
  }
});

test("reduced motion changes the record without a stack", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await watchFlick(page);
  const heading = page.getByRole("heading", { level: 1 });
  const oldTitle = await heading.innerText();
  await page.getByRole("button", { name: "Другое", exact: true }).click();
  await expect(heading).not.toHaveText(oldTitle);
  await expect(page.locator(".shuffle-stack")).toHaveCount(0);
  await page.waitForTimeout(120);
  await expect(page.locator(".shuffle-stack")).toHaveCount(0);
  const flick = await readFlick(page);
  expect(flick.max).toBe(0);
});

test("drawn covers also flick in the stack", async ({ page }) => {
  await page.goto("/?do=train&time=20");
  await page.waitForLoadState("networkidle");
  const heading = page.getByRole("heading", { level: 1 });
  const oldTitle = await heading.innerText();
  await page.getByRole("button", { name: "Другое", exact: true }).click();
  const stack = page.locator(".shuffle-stack");
  await expect(stack).toHaveCount(1);
  await expect(stack.locator(".sleeve svg.missing")).not.toHaveCount(0);
  await expect(stack).toHaveCount(0, { timeout: 2500 });
  await expect(heading).not.toHaveText(oldTitle);
  await expect(page.locator("main .feature .art svg.missing")).toBeVisible();
  expect(await page.locator("main .feature .sleeve").count()).toBe(1);
});
