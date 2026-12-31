import { expect, type Page, test } from "@playwright/test";

const TOUCH_ONLY = "Touch tests only run in the phone project";
const MOVES = ["wear", "side", "wear"] as const;

async function open(page: Page, path = "/") {
  await page.goto(path);
  await page.waitForLoadState("load");
  await page.waitForFunction(
    () => {
      const node = document.querySelector("main");
      return (
        node !== null &&
        Object.keys(node).some(
          (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactContainer$"),
        )
      );
    },
    undefined,
    { timeout: 5000 },
  );
  await page.waitForTimeout(150);
}

function hoverPoint(box: { x: number; y: number; width: number; height: number }) {
  return { x: box.x + box.width - 12, y: box.y + box.height / 2 };
}

function restSnapshot(page: Page) {
  return page.evaluate(() => {
    const brand = document.querySelector(".brand");
    if (brand === null) throw new Error("No brand");
    const items: { path: string; transform: string; display: string }[] = [];
    const walk = (node: Node, path: string) => {
      if (!(node instanceof Element) || node.matches(".ink")) return;
      const style = getComputedStyle(node);
      items.push({ path, transform: style.transform, display: style.display });
      for (const child of node.childNodes) walk(child, `${path}>${child.nodeName}`);
    };
    walk(brand, "brand");
    const rect = (node: Element | null) => {
      if (node === null) throw new Error("Missing resting node");
      const box = node.getBoundingClientRect();
      return [box.x, box.y, box.width, box.height].map((value) => +value.toFixed(2));
    };
    return {
      items,
      boxes: [
        rect(brand),
        rect(brand.querySelector(":scope > .i-logo")),
        rect(brand.querySelector(":scope > .label")),
        rect(brand.querySelector(".letter")),
      ],
    };
  });
}

async function waitRest(page: Page) {
  await page.waitForFunction(
    () => {
      const brand = document.querySelector(".brand");
      if (brand === null) return false;
      if (brand.hasAttribute("data-gesture")) return false;
      return (
        brand
          .getAnimations({ subtree: true })
          .filter((animation) => animation.playState === "running").length === 0
      );
    },
    undefined,
    { timeout: 6000 },
  );
}

/** The copy inside the hover circle must be at the same pose as the original. */
function copyFollows(page: Page, selectors: string[]) {
  return page.evaluate((selectors) => {
    const brand = document.querySelector(".brand");
    if (brand === null) return { ok: false, why: "no brand" };
    for (const selector of selectors) {
      const original = [...brand.querySelectorAll(selector)].filter(
        (node) => node.closest(".ink") === null,
      );
      const copy = [...brand.querySelectorAll(`.ink ${selector}`)];
      if (original.length === 0 || original.length !== copy.length) {
        return { ok: false, why: `${selector}: ${original.length} / ${copy.length}` };
      }
      for (let index = 0; index < original.length; index += 1) {
        const a = getComputedStyle(original[index] as Element).transform;
        const b = getComputedStyle(copy[index] as Element).transform;
        if (a === "none" || a !== b) return { ok: false, why: `${selector}: ${a} vs ${b}` };
      }
    }
    return { ok: true, why: "" };
  }, selectors);
}

test("turns alternate: headphones, side B, headphones, and release returns to rest", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "hover is a mouse gesture");
  await open(page);
  const brand = page.locator(".brand");
  await expect(brand).toHaveAttribute("aria-label", "На слух");
  const before = await restSnapshot(page);
  const box = await brand.boundingBox();
  if (box === null) throw new Error("No brand box");
  const point = hoverPoint(box);

  for (const kind of MOVES) {
    await page.mouse.move(point.x, point.y);
    await expect(brand).toHaveAttribute("data-gesture", kind, { timeout: 1500 });
    await page.waitForTimeout(500);
    const cassette =
      kind === "side"
        ? [".i-logo", ".label", ".cassette", ".reel svg"]
        : [".i-logo", ".cup", ".label .letter:first-child"];
    expect(await copyFollows(page, cassette), `${kind}: copy follows original`).toEqual({
      ok: true,
      why: "",
    });
    if (kind === "side") {
      await expect
        .poll(() =>
          brand.evaluate(
            (node) => getComputedStyle(node.querySelector(".cassette") as Element).display,
          ),
        )
        .toBe("grid");
    } else {
      await expect
        .poll(() =>
          brand.evaluate(
            (node) => getComputedStyle(node.querySelector(".cassette") as Element).display,
          ),
        )
        .toBe("none");
    }

    await page.mouse.move(1, 1);
    await waitRest(page);
    expect(await restSnapshot(page), `${kind}: resting pose`).toEqual(before);
  }
});

test("a return before rest continues the same gesture; the next turn starts from rest", async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, "hover is a mouse gesture");
  await open(page);
  const brand = page.locator(".brand");
  const box = await brand.boundingBox();
  if (box === null) throw new Error("No brand box");
  const point = hoverPoint(box);

  await page.mouse.move(point.x, point.y);
  await expect(brand).toHaveAttribute("data-gesture", "wear", { timeout: 1500 });
  await page.waitForTimeout(300);
  await page.mouse.move(1, 1);
  await page.waitForTimeout(150);
  await expect(brand).not.toHaveAttribute("data-held", /.*/);
  await expect(brand).toHaveAttribute("data-gesture", "wear");
  await page.mouse.move(point.x, point.y);
  await expect(brand).toHaveAttribute("data-gesture", "wear", { timeout: 1500 });
  await expect(brand).toHaveAttribute("data-held", "");
  await page.mouse.move(1, 1);
  await waitRest(page);

  await page.mouse.move(point.x, point.y);
  await expect(brand).toHaveAttribute("data-gesture", "side", { timeout: 1500 });
  await page.mouse.move(1, 1);
  await waitRest(page);
});

test("reduced motion: the logo does not move", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const brand = page.locator(".brand");
  const before = await restSnapshot(page);
  const box = await brand.boundingBox();
  if (box === null) throw new Error("No brand box");
  const point = hoverPoint(box);

  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(500);
  const state = await brand.evaluate((node) => ({
    gesture: node.getAttribute("data-gesture"),
    running: node
      .getAnimations({ subtree: true })
      .filter((animation) => animation.playState === "running").length,
  }));
  expect(state).toEqual({ gesture: null, running: 0 });
  expect(await restSnapshot(page)).toEqual(before);
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400);
  expect(await restSnapshot(page)).toEqual(before);
});

test("click on the logo leads to the home page", async ({ page }) => {
  await open(page, "/catalog");
  const brand = page.locator(".brand");
  const box = await brand.boundingBox();
  if (box === null) throw new Error("No brand box");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page).toHaveURL(/\/$/, { timeout: 5000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("a long touch hold suppresses the browser menu and returns to rest", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, TOUCH_ONLY);
  await open(page);
  const before = await restSnapshot(page);
  const brand = page.locator(".brand");
  const box = await brand.boundingBox();
  if (box === null) throw new Error("No brand box");
  await brand.evaluate(
    (node, point) => {
      node.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 4,
          pointerType: "touch",
          isPrimary: true,
          button: 0,
          clientX: point.x,
          clientY: point.y,
        }),
      );
    },
    { x: box.x + box.width - 12, y: box.y + box.height / 2 },
  );
  await expect(brand).toHaveAttribute("data-gesture", "wear", { timeout: 1500 });
  await page.waitForTimeout(500);
  const menu = await brand.evaluate((node) => {
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    return { dispatched: node.dispatchEvent(event), prevented: event.defaultPrevented };
  });
  expect(menu).toEqual({ dispatched: false, prevented: true });
  await page.waitForTimeout(400);
  await expect(brand).toHaveAttribute("data-gesture", "wear");
  await brand.evaluate((node) => {
    node.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        pointerType: "touch",
        pointerId: 4,
        isPrimary: true,
        button: 0,
      }),
    );
  });
  await waitRest(page);
  expect(await restSnapshot(page)).toEqual(before);
});
