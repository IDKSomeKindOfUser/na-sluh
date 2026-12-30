import { expect, type Locator, type Page, test } from "@playwright/test";

const TOUCH_ONLY = "Touch tests only run in the phone project";
const DESKTOP_ONLY = "Mouse tests only run in the desktop project";
const CHROMIUM_ONLY = "Touch events are dispatched through CDP in Chromium";

interface Point {
  x: number;
  y: number;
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

async function nextFrame(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
}

async function knobBox(page: Page) {
  const knob = page.locator(".knob");
  await knob.scrollIntoViewIfNeeded();
  const box = await knob.boundingBox();
  if (box === null) throw new Error("Knob has no bounding box");
  return box;
}

function stopPoint(box: { x: number; y: number; width: number; height: number }, stop: number) {
  return {
    x: box.x + (box.width * stop) / 5,
    y: box.y + box.height / 2,
  };
}

async function centerOf(locator: Locator): Promise<Point> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("Element has no bounding box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.afterEach(async ({ page }) => {
  const errors = (await page.consoleMessages())
    .filter((message) => message.type() === "error")
    .map((message) => message.text());
  expect(errors).toEqual([]);
});

test("1. touch on the time slider: vertical scroll keeps the address, a tap and a horizontal drag change it", async ({
  page,
  browserName,
  hasTouch,
}) => {
  test.skip(browserName !== "chromium", CHROMIUM_ONLY);
  test.skip(!hasTouch, TOUCH_ONLY);
  const client = await page.context().newCDPSession(page);
  const touch = async (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    point?: Point,
  ) => {
    await client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchStart" || type === "touchMove"
          ? [{ x: Math.round(point?.x ?? 0), y: Math.round(point?.y ?? 0), id: 1 }]
          : [],
    });
  };
  const slider = page.getByRole("slider", { name: /времени|время|длительность/i });

  await page.goto("/");
  await waitForHydration(page);
  await expect(slider).toBeVisible();
  await expect(slider).toHaveValue("1");
  expect(new URL(page.url()).search).toBe("");

  // A vertical scroll starts on another stop of the slider.
  const box = await knobBox(page);
  const start = stopPoint(box, 4);
  await touch("touchStart", start);
  await nextFrame(page);
  expect(await slider.inputValue()).toBe("1");
  expect(new URL(page.url()).search).toBe("");
  expect(
    await page.locator(".scale").evaluate((node) => node.classList.contains("is-dragging")),
  ).toBe(true);
  const distance = Math.max(40, Math.min(120, Math.floor(start.y - 20)));
  for (const part of [0.15, 0.4, 0.7, 1]) {
    await touch("touchMove", { x: start.x, y: start.y - distance * part });
    await nextFrame(page);
  }
  await touch("touchEnd");
  await nextFrame(page);
  await nextFrame(page);
  expect(new URL(page.url()).search).toBe("");
  await expect(slider).toHaveValue("1");
  await expect(slider).toHaveAttribute("aria-valuetext", "30 минут");
  expect(
    await page.locator(".scale").evaluate((node) => node.classList.contains("is-dragging")),
  ).toBe(false);

  // A finished tap on another stop commits that stop.
  await page.goto("/");
  await waitForHydration(page);
  const tapBox = await knobBox(page);
  const tap = stopPoint(tapBox, 4);
  await touch("touchStart", tap);
  await touch("touchEnd");
  await expect(slider).toHaveValue("4");
  await expect
    .poll(() => Object.fromEntries(new URL(page.url()).searchParams))
    .toEqual({ time: "90" });

  // A clear horizontal drag commits stops while moving and settles on release.
  await page.goto("/");
  await waitForHydration(page);
  const dragBox = await knobBox(page);
  const from = stopPoint(dragBox, 1);
  const to = stopPoint(dragBox, 4);
  await touch("touchStart", from);
  await nextFrame(page);
  for (let step = 1; step <= 8; step++) {
    await touch("touchMove", {
      x: from.x + ((to.x - from.x) * step) / 8,
      y: from.y,
    });
    await nextFrame(page);
  }
  await touch("touchEnd");
  await expect(slider).toHaveValue("4");
  await expect
    .poll(() => Object.fromEntries(new URL(page.url()).searchParams))
    .toEqual({ time: "90" });
});

test("3. the native select reports the custom listbox with aria-expanded and aria-controls", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, DESKTOP_ONLY);
  await page.goto("/catalog");
  await waitForHydration(page);
  const select = page.locator('select[name="topic"]');
  const listbox = page.getByRole("listbox", { name: "Тема", exact: true });

  await expect(select).toHaveAttribute("aria-haspopup", "listbox");
  await expect(select).toHaveAttribute("aria-expanded", "false");
  expect(await select.getAttribute("aria-controls")).toBeNull();

  const point = await centerOf(select);
  await page.mouse.click(point.x, point.y);
  await expect(listbox).toBeVisible();
  const listId = await listbox.getAttribute("id");
  expect(listId).not.toBeNull();
  await expect(select).toHaveAttribute("aria-expanded", "true");
  await expect(select).toHaveAttribute("aria-controls", listId ?? "");

  await page.keyboard.press("Escape");
  await expect(listbox).toHaveCount(0);
  await expect(select).toHaveAttribute("aria-expanded", "false");
  expect(await select.getAttribute("aria-controls")).toBeNull();
  await expect(select).toBeFocused();
});
