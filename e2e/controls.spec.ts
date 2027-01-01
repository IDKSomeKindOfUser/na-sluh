import { expect, type Locator, type Page, test } from "@playwright/test";
import { TIME_LABELS } from "../src/home/recommend";

const SELECTS = [
  { name: "topic", label: "Тема" },
  { name: "kind", label: "Формат" },
  { name: "sitting", label: "Сколько времени" },
] as const;

type SelectName = (typeof SELECTS)[number]["name"];

const DESKTOP_ONLY = "Mouse tests only run in the desktop project";
const TOUCH_ONLY = "Touch tests only run in the phone project";

test.afterEach(async ({ page }) => {
  const errors = (await page.consoleMessages())
    .filter((message) => message.type() === "error")
    .map((message) => message.text());
  expect(errors).toEqual([]);
});

function selectField(page: Page, name: SelectName): Locator {
  return page.locator(`select[name="${name}"]`);
}

function listboxFor(page: Page, name: SelectName): Locator {
  const spec = SELECTS.find((item) => item.name === name);
  if (spec === undefined) throw new Error(`Unknown select ${name}`);
  return page.getByRole("listbox", { name: spec.label, exact: true });
}

async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("Element has no bounding box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function clickSelect(page: Page, select: Locator) {
  const point = await centerOf(select);
  await page.mouse.click(point.x, point.y);
}

async function nativeOptions(select: Locator): Promise<{ text: string; value: string }[]> {
  return select.locator("option").evaluateAll((nodes) =>
    nodes.map((node) => ({
      text: (node.textContent ?? "").trim(),
      value: node instanceof HTMLOptionElement ? node.value : (node.getAttribute("value") ?? ""),
    })),
  );
}

async function listboxOptions(
  listbox: Locator,
): Promise<{ text: string; selected: string | null }[]> {
  return listbox.getByRole("option").evaluateAll((nodes) =>
    nodes.map((node) => ({
      text: (node.textContent ?? "").trim(),
      selected: node.getAttribute("aria-selected"),
    })),
  );
}

async function activeOption(
  listbox: Locator,
): Promise<{ id: string | null; exists: boolean; text: string | null }> {
  return listbox.evaluate((node) => {
    const id = node.getAttribute("aria-activedescendant");
    if (id === null) return { id: null, exists: false, text: null };
    const active = document.getElementById(id);
    return {
      id,
      exists: active !== null && node.contains(active) && active.getAttribute("role") === "option",
      text: active?.textContent?.trim() ?? null,
    };
  });
}

async function expectActiveOption(listbox: Locator, text: string) {
  await expect.poll(async () => (await activeOption(listbox)).text).toBe(text);
  const active = await activeOption(listbox);
  expect(active.id).not.toBeNull();
  expect(active.exists).toBe(true);
}

async function nextFrame(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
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

async function openFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Фильтры/ });
  if (!(await toggle.isVisible())) return;
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await expect
      .poll(async () => {
        if ((await toggle.getAttribute("aria-expanded")) === "true") return true;
        await toggle.click({ timeout: 1000 }).catch(() => {});
        return (await toggle.getAttribute("aria-expanded")) === "true";
      })
      .toBe(true);
  }
  const id = await toggle.getAttribute("aria-controls");
  if (id !== null) {
    await page
      .locator(`#${id}`)
      .evaluate((node) =>
        Promise.all(
          node.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
        ),
      );
  }
}

function translateX(transform: string | null | undefined): number | null {
  if (transform === null || transform === undefined) return null;
  const value = transform.trim();
  if (value === "" || value === "none") return value === "none" ? 0 : null;
  const matrix = /^matrix\((.+)\)$/.exec(value);
  if (matrix !== null) {
    const parts = (matrix[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length === 6 && parts[4] !== undefined && Number.isFinite(parts[4])) return parts[4];
    return null;
  }
  const matrix3d = /^matrix3d\((.+)\)$/.exec(value);
  if (matrix3d !== null) {
    const parts = (matrix3d[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length === 16 && parts[12] !== undefined && Number.isFinite(parts[12])) {
      return parts[12];
    }
  }
  return null;
}

interface KnobState {
  min: number;
  max: number;
  stop: number;
  knobWidth: number;
  knobWidthBefore: number;
  transform: string | null;
}

async function readKnob(page: Page): Promise<KnobState> {
  return page.evaluate(() => {
    const knob = document.querySelector(".knob");
    const input = document.querySelector('input[type="range"]');
    if (!(knob instanceof HTMLElement) || !(input instanceof HTMLInputElement)) {
      throw new Error("Slider or knob is missing");
    }
    const before = getComputedStyle(knob, "::before");
    const width = Number.parseFloat(before.width);
    const boxSizing = before.boxSizing === "content-box";
    const borderAndPadding = boxSizing
      ? [
          before.paddingLeft,
          before.paddingRight,
          before.borderLeftWidth,
          before.borderRightWidth,
        ].reduce((sum, part) => sum + Number.parseFloat(part || "0"), 0)
      : 0;
    return {
      min: Number(input.min === "" ? "0" : input.min),
      max: Number(input.max === "" ? "100" : input.max),
      stop: Number(input.value),
      knobWidth: knob.getBoundingClientRect().width,
      knobWidthBefore: width + borderAndPadding,
      transform: before.transform,
    };
  });
}

function expectedKnobX(state: KnobState, stop = state.stop): number {
  const position = state.max === state.min ? 0 : (stop - state.min) / (state.max - state.min);
  return position * state.knobWidth - state.knobWidthBefore / 2;
}

function knobX(state: KnobState): number {
  const x = translateX(state.transform);
  if (x === null) throw new Error(`Unexpected knob transform: ${String(state.transform)}`);
  return x;
}

test.describe("catalog dropdown", () => {
  test("1. click opens a named listbox with the native options, selection, focus and active option", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, DESKTOP_ONLY);
    await page.goto("/catalog");
    await waitForHydration(page);
    await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();

    for (const { name } of SELECTS) {
      const select = selectField(page, name);
      await expect(select).toHaveCount(1);
      const native = await nativeOptions(select);
      expect(native.length).toBeGreaterThan(1);

      await clickSelect(page, select);
      const listbox = listboxFor(page, name);
      await expect(listbox).toBeVisible();
      await expect(listbox).toBeFocused();

      const options = await listboxOptions(listbox);
      expect(options.map((option) => option.text)).toEqual(native.map((option) => option.text));
      const selected = options.filter((option) => option.selected === "true");
      expect(selected).toHaveLength(1);

      const active = await activeOption(listbox);
      expect(active.id).not.toBeNull();
      expect(active.exists).toBe(true);

      await page.keyboard.press("Escape");
      await expect(listbox).toBeHidden();
      await expect(select).toBeFocused();
    }
  });

  test("2. clicking an option updates the address and select, closes the panel and returns focus", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, DESKTOP_ONLY);
    await page.goto("/catalog");
    await waitForHydration(page);
    const select = selectField(page, "topic");
    const options = await nativeOptions(select);
    const index = options.findIndex((option) => option.value !== "");
    const target = options[index];
    if (target === undefined) throw new Error("No topic option to select");

    await clickSelect(page, select);
    const listbox = listboxFor(page, "topic");
    await expect(listbox).toBeVisible();
    await listbox.getByRole("option").nth(index).click();

    await expect(listbox).toBeHidden();
    await expect(select).toHaveValue(target.value);
    await expect(select).toBeFocused();
    await expect
      .poll(() => {
        const url = new URL(page.url());
        return { pathname: url.pathname, params: Object.fromEntries(url.searchParams) };
      })
      .toEqual({ pathname: "/catalog", params: { topic: target.value } });
  });

  test("3. keyboard opens, moves, typeahead chooses, Escape cancels and Tab leaves to the next control", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, DESKTOP_ONLY);
    await page.goto("/catalog");
    await waitForHydration(page);
    const select = selectField(page, "topic");
    const options = await nativeOptions(select);
    const first = options[0];
    const last = options.at(-1);
    if (first === undefined || last === undefined || options.length < 4) {
      throw new Error("Not enough topic options for the keyboard test");
    }
    const asciiTarget = options.find(
      (option) => option.value !== "" && /^[A-Za-z0-9]{2,}$/.test(option.text),
    );
    if (asciiTarget === undefined) {
      throw new Error("No ASCII topic option for typeahead");
    }

    await select.focus();
    await page.keyboard.press("Enter");
    const listbox = listboxFor(page, "topic");
    await expect(listbox).toBeVisible();
    await expect(listbox).toBeFocused();

    const startId = (await activeOption(listbox)).id;
    await page.keyboard.press("ArrowDown");
    await expectActiveOption(listbox, options[1]?.text ?? "");
    const afterDown = await activeOption(listbox);
    expect(afterDown.id).not.toBe(startId);

    await page.keyboard.press("End");
    await expectActiveOption(listbox, last.text);
    const afterEnd = await activeOption(listbox);
    expect(afterEnd.id).not.toBe(afterDown.id);

    await page.keyboard.press("Home");
    await expectActiveOption(listbox, first.text);
    const afterHome = await activeOption(listbox);
    expect(afterHome.id).not.toBe(afterEnd.id);

    await page.keyboard.type(asciiTarget.text);
    await expectActiveOption(listbox, asciiTarget.text);
    expect((await activeOption(listbox)).id).not.toBe(afterHome.id);

    await page.keyboard.press("Enter");
    await expect(listbox).toBeHidden();
    await expect(select).toHaveValue(asciiTarget.value);
    await expect(select).toBeFocused();
    await expect
      .poll(() => Object.fromEntries(new URL(page.url()).searchParams))
      .toEqual({ topic: asciiTarget.value });

    const chosenUrl = page.url();
    await page.keyboard.press("Enter");
    await expect(listbox).toBeVisible();
    const beforeEscape = await activeOption(listbox);
    await page.keyboard.press("ArrowDown");
    const afterEscapeMove = await activeOption(listbox);
    expect(afterEscapeMove.id).not.toBe(beforeEscape.id);
    await page.keyboard.press("Escape");
    await expect(listbox).toBeHidden();
    await expect(select).toBeFocused();
    expect(page.url()).toBe(chosenUrl);

    await page.keyboard.press("Enter");
    await expect(listbox).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(listbox).toBeHidden();
    await expect(selectField(page, "kind")).toBeFocused();
    expect(page.url()).toBe(chosenUrl);
  });

  test("4. outside click, second select click and choosing the current value close the panel", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, DESKTOP_ONLY);
    await page.goto("/catalog");
    await waitForHydration(page);
    const select = selectField(page, "topic");
    const listbox = listboxFor(page, "topic");

    await clickSelect(page, select);
    await expect(listbox).toBeVisible();
    const heading = page.getByRole("heading", { level: 1, name: "Каталог" });
    const point = await centerOf(heading);
    await page.mouse.click(point.x, point.y);
    await expect(listbox).toBeHidden();

    await clickSelect(page, select);
    await expect(listbox).toBeVisible();
    await clickSelect(page, select);
    await expect(listbox).toBeHidden();

    await page.goto("/catalog?topic=games");
    await waitForHydration(page);
    const options = await nativeOptions(select);
    const currentIndex = options.findIndex((option) => option.value === "games");
    if (currentIndex < 0) throw new Error("Topic games is not offered");
    await clickSelect(page, select);
    await expect(listbox).toBeVisible();
    const before = page.url();
    await listbox.getByRole("option").nth(currentIndex).click();
    await expect(listbox).toBeHidden();
    await nextFrame(page);
    expect(page.url()).toBe(before);
    await expect(select).toHaveValue("games");
  });

  test("5. the panel fits the window at 1440 and 800 px and scrolls inside at 420 px height", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, DESKTOP_ONLY);
    for (const width of [1440, 800]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/catalog");
      await waitForHydration(page);
      const select = selectField(page, "topic");
      await clickSelect(page, select);
      const listbox = listboxFor(page, "topic");
      await expect(listbox).toBeVisible();
      const box = await listbox.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
        };
      });
      expect(box.left, `${width}px left`).toBeGreaterThanOrEqual(-0.5);
      expect(box.top, `${width}px top`).toBeGreaterThanOrEqual(-0.5);
      expect(box.right, `${width}px right`).toBeLessThanOrEqual(box.innerWidth + 0.5);
      expect(box.bottom, `${width}px bottom`).toBeLessThanOrEqual(box.innerHeight + 0.5);
      expect(box.scrollWidth, `${width}px horizontal scroll`).toBeLessThanOrEqual(box.innerWidth);
    }

    await page.setViewportSize({ width: 800, height: 420 });
    await page.goto("/catalog");
    await waitForHydration(page);
    const select = selectField(page, "topic");
    await clickSelect(page, select);
    const listbox = listboxFor(page, "topic");
    await expect(listbox).toBeVisible();
    const short = await listbox.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      const before = node.scrollTop;
      node.scrollTop = 1000;
      const after = node.scrollTop;
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
        overflowY: style.overflowY,
        before,
        after,
      };
    });
    expect(short.left).toBeGreaterThanOrEqual(-0.5);
    expect(short.top).toBeGreaterThanOrEqual(-0.5);
    expect(short.right).toBeLessThanOrEqual(short.innerWidth + 0.5);
    expect(short.bottom).toBeLessThanOrEqual(short.innerHeight + 0.5);
    expect(short.scrollHeight).toBeGreaterThan(short.clientHeight);
    expect(short.overflowY).toMatch(/^(auto|scroll)$/);
    expect(short.after).toBeGreaterThan(short.before);
  });

  test("6. opening animates opacity, clip-path and transform, then settles at opacity 1", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, DESKTOP_ONLY);
    await page.goto("/catalog");
    await waitForHydration(page);
    const select = selectField(page, "topic");

    await page.evaluate(() => {
      const win = window as unknown as {
        __openFrames?: {
          t: number;
          present: boolean;
          opacity: string | null;
          clipPath: string | null;
          transform: string | null;
        }[];
        __openDone?: boolean;
      };
      win.__openFrames = [];
      win.__openDone = false;
      let started = false;
      const begin = () => {
        if (started) return;
        started = true;
        document.removeEventListener("pointerdown", begin, true);
        document.removeEventListener("click", begin, true);
        const start = performance.now();
        const tick = () => {
          const elapsed = performance.now() - start;
          const node = document.querySelector('[role="listbox"]');
          if (node === null) {
            win.__openFrames?.push({
              t: elapsed,
              present: false,
              opacity: null,
              clipPath: null,
              transform: null,
            });
          } else {
            const style = getComputedStyle(node);
            win.__openFrames?.push({
              t: elapsed,
              present: true,
              opacity: style.opacity,
              clipPath: style.clipPath,
              transform: style.transform,
            });
          }
          if (elapsed >= 800) {
            win.__openDone = true;
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      };
      document.addEventListener("pointerdown", begin, true);
      document.addEventListener("click", begin, true);
    });

    await clickSelect(page, select);
    await page.waitForFunction(
      () => (window as unknown as { __openDone?: boolean }).__openDone === true,
      undefined,
      { timeout: 5000 },
    );
    const frames = await page.evaluate(
      () =>
        (
          window as unknown as {
            __openFrames?: {
              t: number;
              present: boolean;
              opacity: string | null;
              clipPath: string | null;
              transform: string | null;
            }[];
          }
        ).__openFrames ?? [],
    );
    const shown = frames.filter((frame) => frame.present);
    const stateOf = (frame: (typeof shown)[number]) =>
      `${frame.opacity ?? ""}|${frame.clipPath ?? ""}|${frame.transform ?? ""}`;
    const states = new Set(shown.filter((frame) => frame.t <= 600).map((frame) => stateOf(frame)));
    expect(states.size, `states within 600ms: ${[...states].join(" / ")}`).toBeGreaterThanOrEqual(
      8,
    );
    const last = shown.at(-1);
    expect(last?.opacity).toBe("1");
    expect(shown.length).toBeGreaterThanOrEqual(3);
    const tail = shown.slice(-3).map((frame) => stateOf(frame));
    expect(new Set(tail).size).toBe(1);
  });

  test("6b. reduced motion opens without running animations", async ({ page, hasTouch }) => {
    test.skip(hasTouch, DESKTOP_ONLY);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/catalog");
    await waitForHydration(page);
    const select = selectField(page, "topic");
    await clickSelect(page, select);
    const listbox = listboxFor(page, "topic");
    await expect(listbox).toBeVisible();
    const running = await page.evaluate(() => document.getAnimations().length);
    expect(running).toBe(0);
  });

  test("7. a tap on the select does not open the custom listbox on a phone", async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, TOUCH_ONLY);
    await page.goto("/catalog");
    await waitForHydration(page);
    await openFilters(page);
    for (const { name } of SELECTS) {
      const select = selectField(page, name);
      const point = await centerOf(select);
      await page.touchscreen.tap(point.x, point.y);
      await nextFrame(page);
      await nextFrame(page);
      await expect(listboxFor(page, name)).toBeHidden();
      // A native phone picker may be open; dismiss it before the next tap and context close.
      await page.keyboard.press("Escape");
    }
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("8. the three native selects stay visible in the form with their options", async ({
      page,
    }) => {
      await page.goto("/catalog");
      await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();
      const form = page.getByRole("search");
      for (const { name } of SELECTS) {
        const select = form.locator(`select[name="${name}"]`);
        await expect(select).toBeVisible();
        const options = select.locator("option");
        expect(await options.count()).toBeGreaterThan(1);
        const texts = (await options.allTextContents()).map((text) => text.trim());
        expect(texts.every((text) => text !== "")).toBe(true);
      }
    });
  });
});

test.describe("home slider and toggle", () => {
  test("9. dragging the thumb gives intermediate positions and snaps to the stop on release", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, DESKTOP_ONLY);
    await page.goto("/");
    await waitForHydration(page);
    const slider = page.getByRole("slider", { name: /времени|время|длительность/i });
    await expect(slider).toBeVisible();
    await expect(slider).toHaveAttribute("type", "range");
    const before = await readKnob(page);
    const knobBox = await page.locator(".knob").boundingBox();
    if (knobBox === null) throw new Error("Knob has no bounding box");

    const targetStop = Math.min(before.max, before.stop + 2);
    expect(targetStop).toBeGreaterThan(before.stop);
    const fraction = (stop: number) => (stop - before.min) / (before.max - before.min);
    const y = knobBox.y + knobBox.height / 2;
    const startX = knobBox.x + fraction(before.stop) * knobBox.width;
    const targetX = knobBox.x + fraction(targetStop) * knobBox.width;

    await page.mouse.move(startX, y);
    await page.mouse.down();
    const positions: number[] = [];
    for (let step = 1; step <= 24; step++) {
      const x = startX + ((targetX - startX) * step) / 24;
      await page.mouse.move(x, y, { steps: 1 });
      await nextFrame(page);
      const state = await readKnob(page);
      positions.push(Math.round(knobX(state) * 100) / 100);
    }
    const distinct = new Set(positions);
    expect(
      distinct.size,
      `distinct knob positions while dragging: ${[...distinct].join(", ")}`,
    ).toBeGreaterThanOrEqual(15);
    await page.mouse.up();

    await expect.poll(async () => Number(await slider.inputValue())).toBe(targetStop);
    await expect
      .poll(
        async () => {
          const state = await readKnob(page);
          return Math.abs(knobX(state) - expectedKnobX(state));
        },
        { timeout: 1000, message: "knob snaps to the stop after release" },
      )
      .toBeLessThanOrEqual(1);
  });

  test("10. keyboard ArrowRight animates through at least six intermediate knob positions and updates text at once", async ({
    page,
  }) => {
    await page.goto("/");
    await waitForHydration(page);
    const slider = page.getByRole("slider", { name: /времени|время|длительность/i });
    await expect(slider).toBeVisible();
    const before = await readKnob(page);
    const initialX = knobX(before);
    const newStop = before.stop + 1;
    const expectedLabel = TIME_LABELS[newStop];
    if (expectedLabel === undefined) throw new Error("No next time stop");
    const expectedFinal = expectedKnobX(before, newStop);

    await slider.focus();
    await page.keyboard.press("ArrowRight");
    const motion = await page.evaluate(() => {
      const knob = document.querySelector(".knob");
      const input = document.querySelector('input[type="range"]');
      const amount = document.getElementById("amount");
      if (!(knob instanceof HTMLElement)) throw new Error("No knob");
      void getComputedStyle(knob, "::before").transform;
      const transition = knob
        .getAnimations({ subtree: true })
        .find(
          (animation): animation is CSSTransition =>
            animation instanceof CSSTransition &&
            animation.transitionProperty === "transform" &&
            animation.effect instanceof KeyframeEffect &&
            animation.effect.target === knob &&
            animation.effect.pseudoElement === "::before",
        );
      const immediate = {
        value: input instanceof HTMLInputElement ? input.value : "",
        valueText:
          input instanceof HTMLInputElement ? (input.getAttribute("aria-valuetext") ?? "") : "",
        amount: (amount?.textContent ?? "").trim(),
      };
      if (transition === undefined) return { immediate, duration: 0, samples: [] };
      const effect = transition.effect;
      if (!(effect instanceof KeyframeEffect)) return { immediate, duration: 0, samples: [] };
      transition.pause();
      const timing = effect.getTiming();
      const duration = Number(timing.duration);
      const delay = Number(timing.delay);
      const samples = Array.from({ length: 21 }, (_, index) => {
        transition.currentTime = delay + (duration * index) / 20;
        return {
          transform: getComputedStyle(knob, "::before").transform,
          amount: (amount?.textContent ?? "").trim(),
          value: input instanceof HTMLInputElement ? input.value : "",
          valueText:
            input instanceof HTMLInputElement ? (input.getAttribute("aria-valuetext") ?? "") : "",
        };
      });
      transition.finish();
      return { immediate, duration, samples };
    });
    expect(motion.immediate.value).toBe(String(newStop));
    expect(motion.immediate.valueText).toBe(expectedLabel);
    expect(motion.immediate.amount).toBe(expectedLabel);
    expect(motion.duration, "knob transform transition").toBeGreaterThanOrEqual(6 * (1000 / 60));
    expect(motion.samples.length).toBeGreaterThan(0);
    for (const sample of motion.samples) {
      expect(sample.amount, "amount never shows two values").toBe(expectedLabel);
      expect(sample.valueText, "aria-valuetext").toBe(expectedLabel);
      expect(sample.value, "input value").toBe(String(newStop));
    }
    const xs = motion.samples.map((sample) => {
      const x = translateX(sample.transform);
      if (x === null) throw new Error(`Bad knob transform: ${sample.transform}`);
      return x;
    });
    const unique = [...new Set(xs.map((x) => Number(x.toFixed(2))))];
    const intermediate = unique.filter(
      (x) => Math.abs(x - initialX) > 0.5 && Math.abs(x - expectedFinal) > 0.5,
    );
    expect(
      intermediate.length,
      `intermediate knob positions: ${intermediate.join(", ")}`,
    ).toBeGreaterThanOrEqual(6);
    const last = xs.at(-1);
    expect(last).toBeDefined();
    expect(Math.abs((last ?? Number.NaN) - expectedFinal)).toBeLessThanOrEqual(1);
    const finalState = await readKnob(page);
    expect(finalState.stop).toBe(newStop);
    expect(Math.abs(knobX(finalState) - expectedKnobX(finalState))).toBeLessThanOrEqual(1);
    // The scrubbing above happens in one task; a label that changes later needs real frames.
    const later = await page.evaluate(async () => {
      const seen: { amount: string; value: string; valueText: string }[] = [];
      for (let frame = 0; frame < 30; frame++) {
        await new Promise(requestAnimationFrame);
        const input = document.querySelector('input[type="range"]');
        seen.push({
          amount: (document.getElementById("amount")?.textContent ?? "").trim(),
          value: input instanceof HTMLInputElement ? input.value : "",
          valueText:
            input instanceof HTMLInputElement ? (input.getAttribute("aria-valuetext") ?? "") : "",
        });
      }
      return seen;
    });
    for (const frame of later) {
      expect(frame).toEqual({
        amount: expectedLabel,
        value: String(newStop),
        valueText: expectedLabel,
      });
    }
  });

  test("11. clicking Кусками changes aria-pressed at once and moves the thumb through intermediate transforms", async ({
    page,
  }) => {
    await page.goto("/");
    await waitForHydration(page);
    const toggle = page.locator(".toggle");
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    const initialTransform = await toggle
      .locator(".traveller")
      .first()
      .evaluate((node) => getComputedStyle(node).transform);
    const initialX = translateX(initialTransform);
    expect(initialX).not.toBeNull();

    await toggle.click();
    expect(await toggle.getAttribute("aria-pressed")).toBe("true");
    const motion = await page.evaluate(() => {
      const toggle = document.querySelector(".toggle");
      const thumb = toggle?.querySelector(".traveller");
      if (!(thumb instanceof HTMLElement)) throw new Error("No toggle traveller");
      void getComputedStyle(thumb).transform;
      const transition = thumb
        .getAnimations()
        .find(
          (animation): animation is CSSTransition =>
            animation instanceof CSSTransition &&
            animation.transitionProperty === "transform" &&
            animation.effect instanceof KeyframeEffect &&
            animation.effect.target === thumb,
        );
      if (transition === undefined) {
        return { duration: 0, samples: [], finalTransform: getComputedStyle(thumb).transform };
      }
      const effect = transition.effect;
      if (!(effect instanceof KeyframeEffect)) {
        return { duration: 0, samples: [], finalTransform: getComputedStyle(thumb).transform };
      }
      transition.pause();
      const timing = effect.getTiming();
      const duration = Number(timing.duration);
      const delay = Number(timing.delay);
      const samples = Array.from({ length: 21 }, (_, index) => {
        transition.currentTime = delay + (duration * index) / 20;
        return {
          transform: getComputedStyle(thumb).transform,
          pressed: toggle?.getAttribute("aria-pressed") ?? null,
        };
      });
      transition.finish();
      return { duration, samples, finalTransform: getComputedStyle(thumb).transform };
    });
    expect(motion.duration, "toggle transform transition").toBeGreaterThanOrEqual(6 * (1000 / 60));
    expect(motion.samples.length).toBeGreaterThan(0);
    const xs = motion.samples.map((sample) => {
      const x = translateX(sample.transform);
      if (x === null) throw new Error(`Bad toggle transform: ${sample.transform}`);
      return x;
    });
    const finalX = translateX(motion.finalTransform);
    if (finalX === null) throw new Error(`Bad toggle transform: ${motion.finalTransform}`);
    expect(Math.abs(finalX - (initialX ?? 0))).toBeGreaterThan(1);
    const unique = [...new Set(xs.map((x) => Number(x.toFixed(2))))];
    const intermediate = unique.filter(
      (x) => Math.abs(x - (initialX ?? 0)) > 0.25 && Math.abs(x - finalX) > 0.25,
    );
    expect(
      intermediate.length,
      `intermediate toggle transforms: ${intermediate.join(", ")}`,
    ).toBeGreaterThanOrEqual(6);
    for (const sample of motion.samples) expect(sample.pressed).toBe("true");
    expect(Math.abs((xs.at(-1) ?? Number.NaN) - finalX)).toBeLessThanOrEqual(1);
    // The thumb stays where it arrived: a late jump back needs real frames to show.
    const later = await page.evaluate(async () => {
      const seen: { transform: string; pressed: string | null }[] = [];
      for (let frame = 0; frame < 30; frame++) {
        await new Promise(requestAnimationFrame);
        const toggle = document.querySelector(".toggle");
        const thumb = toggle?.querySelector(".traveller");
        seen.push({
          transform: thumb instanceof HTMLElement ? getComputedStyle(thumb).transform : "",
          pressed: toggle?.getAttribute("aria-pressed") ?? null,
        });
      }
      return seen;
    });
    for (const frame of later) {
      expect(frame).toEqual({ transform: motion.finalTransform, pressed: "true" });
    }
  });

  test("12. reduced motion puts the knob and toggle in their final places on the first frames without running controls animations", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await waitForHydration(page);
    const slider = page.getByRole("slider", { name: /времени|время|длительность/i });
    const toggle = page.locator(".toggle");
    await expect(slider).toBeVisible();
    await expect(toggle).toBeVisible();

    const before = await readKnob(page);
    const newStop = before.stop + 1;
    const expectedFinal = expectedKnobX(before, newStop);
    const initialToggle = translateX(
      await toggle
        .locator(".traveller")
        .first()
        .evaluate((node) => getComputedStyle(node).transform),
    );
    expect(initialToggle).not.toBeNull();

    await page.evaluate(() => {
      const win = window as unknown as {
        __reduceKnob?: {
          transform: string;
          animations: number;
          value: string;
        }[];
        __reduceKnobDone?: boolean;
      };
      win.__reduceKnob = [];
      win.__reduceKnobDone = false;
      const countAnimations = () => {
        const controls = document.querySelector(".controls");
        if (controls === null) return 0;
        const own = controls.getAnimations({ subtree: true });
        const all = document.getAnimations().filter((animation) => {
          const target =
            animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
          return target !== null && (target === controls || controls.contains(target));
        });
        return new Set([...own, ...all]).size;
      };
      const begin = (event: KeyboardEvent) => {
        if (event.key !== "ArrowRight") return;
        window.removeEventListener("keydown", begin, true);
        let left = 6;
        const tick = () => {
          const knob = document.querySelector(".knob");
          const input = document.querySelector('input[type="range"]');
          win.__reduceKnob?.push({
            transform: knob === null ? "" : getComputedStyle(knob, "::before").transform,
            animations: countAnimations(),
            value: input instanceof HTMLInputElement ? input.value : "",
          });
          left -= 1;
          if (left <= 0) {
            win.__reduceKnobDone = true;
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      };
      window.addEventListener("keydown", begin, true);
    });

    await slider.focus();
    await page.keyboard.press("ArrowRight");
    const knobImmediate = await page.evaluate(() => {
      const knob = document.querySelector(".knob");
      const input = document.querySelector('input[type="range"]');
      return {
        transform: knob === null ? "" : getComputedStyle(knob, "::before").transform,
        value: input instanceof HTMLInputElement ? input.value : "",
      };
    });
    expect(knobImmediate.value).toBe(String(newStop));
    expect(
      Math.abs((translateX(knobImmediate.transform) ?? Number.NaN) - expectedFinal),
      "knob already at its stop right after ArrowRight",
    ).toBeLessThanOrEqual(1);
    await page.waitForFunction(
      () => (window as unknown as { __reduceKnobDone?: boolean }).__reduceKnobDone === true,
      undefined,
      { timeout: 5000 },
    );
    const knobFrames = await page.evaluate(
      () =>
        (
          window as unknown as {
            __reduceKnob?: { transform: string; animations: number; value: string }[];
          }
        ).__reduceKnob ?? [],
    );
    expect(knobFrames.length).toBe(6);
    for (const frame of knobFrames) {
      expect(frame.animations, "no animations inside .controls after slider change").toBe(0);
      expect(frame.value).toBe(String(newStop));
      expect(
        Math.abs((translateX(frame.transform) ?? Number.NaN) - expectedFinal),
        "knob stays at its stop on the first frames",
      ).toBeLessThanOrEqual(1);
    }

    await page.evaluate(() => {
      const win = window as unknown as {
        __reduceToggle?: {
          transform: string;
          pressed: string | null;
          animations: number;
        }[];
        __reduceToggleDone?: boolean;
      };
      win.__reduceToggle = [];
      win.__reduceToggleDone = false;
      const countAnimations = () => {
        const controls = document.querySelector(".controls");
        if (controls === null) return 0;
        const own = controls.getAnimations({ subtree: true });
        const all = document.getAnimations().filter((animation) => {
          const target =
            animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
          return target !== null && (target === controls || controls.contains(target));
        });
        return new Set([...own, ...all]).size;
      };
      let started = false;
      const begin = () => {
        if (started) return;
        started = true;
        document.removeEventListener("click", begin, true);
        let left = 6;
        const tick = () => {
          const toggle = document.querySelector(".toggle");
          const thumb = document.querySelector(".toggle .traveller");
          win.__reduceToggle?.push({
            transform: thumb === null ? "" : getComputedStyle(thumb).transform,
            pressed: toggle?.getAttribute("aria-pressed") ?? null,
            animations: countAnimations(),
          });
          left -= 1;
          if (left <= 0) {
            win.__reduceToggleDone = true;
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      };
      document.addEventListener("click", begin, true);
    });

    await toggle.click();
    expect(await toggle.getAttribute("aria-pressed")).toBe("true");
    await page.waitForFunction(
      () => (window as unknown as { __reduceToggleDone?: boolean }).__reduceToggleDone === true,
      undefined,
      { timeout: 5000 },
    );
    const toggleFrames = await page.evaluate(
      () =>
        (
          window as unknown as {
            __reduceToggle?: {
              transform: string;
              pressed: string | null;
              animations: number;
            }[];
          }
        ).__reduceToggle ?? [],
    );
    expect(toggleFrames.length).toBe(6);
    const toggleXs = toggleFrames.map((frame) => {
      const x = translateX(frame.transform);
      if (x === null) throw new Error(`Bad toggle transform: ${frame.transform}`);
      return x;
    });
    const finalToggle = toggleXs.at(-1);
    if (finalToggle === undefined) throw new Error("No toggle frames");
    expect(Math.abs(finalToggle - (initialToggle ?? 0))).toBeGreaterThan(1);
    for (const [index, frame] of toggleFrames.entries()) {
      expect(frame.animations, "no animations inside .controls after toggle").toBe(0);
      expect(frame.pressed).toBe("true");
      expect(Math.abs((toggleXs[index] ?? Number.NaN) - finalToggle)).toBeLessThanOrEqual(1);
    }
  });

  test("12b. reduced motion places the knob at its stop on the first frames after a track click", async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, DESKTOP_ONLY);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await waitForHydration(page);
    const slider = page.getByRole("slider", { name: /времени|время|длительность/i });
    await expect(slider).toBeVisible();
    const before = await readKnob(page);
    const knobBox = await page.locator(".knob").boundingBox();
    if (knobBox === null) throw new Error("Knob has no bounding box");
    const y = knobBox.y + knobBox.height / 2;
    const clickFraction = before.stop / before.max < 0.5 ? 0.8 : 0.1;
    const clickX = knobBox.x + knobBox.width * clickFraction;

    await page.evaluate(() => {
      const win = window as unknown as {
        __clickKnob?: { transform: string; value: string }[];
        __clickKnobDone?: boolean;
      };
      win.__clickKnob = [];
      win.__clickKnobDone = false;
      let started = false;
      const begin = () => {
        if (started) return;
        started = true;
        document.removeEventListener("pointerdown", begin, true);
        let left = 6;
        const tick = () => {
          const knob = document.querySelector(".knob");
          const input = document.querySelector('input[type="range"]');
          win.__clickKnob?.push({
            transform: knob === null ? "" : getComputedStyle(knob, "::before").transform,
            value: input instanceof HTMLInputElement ? input.value : "",
          });
          left -= 1;
          if (left <= 0) {
            win.__clickKnobDone = true;
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      };
      document.addEventListener("pointerdown", begin, true);
    });

    await page.mouse.click(clickX, y);
    const valueAfter = Number(await slider.inputValue());
    expect(valueAfter).not.toBe(before.stop);
    const after = await readKnob(page);
    const target = expectedKnobX(after, valueAfter);
    await page.waitForFunction(
      () => (window as unknown as { __clickKnobDone?: boolean }).__clickKnobDone === true,
      undefined,
      { timeout: 5000 },
    );
    const frames = await page.evaluate(
      () =>
        (
          window as unknown as {
            __clickKnob?: { transform: string; value: string }[];
          }
        ).__clickKnob ?? [],
    );
    expect(frames.length).toBe(6);
    for (const frame of frames) {
      expect(frame.value).toBe(String(valueAfter));
      expect(
        Math.abs((translateX(frame.transform) ?? Number.NaN) - target),
        "knob at its stop on the first frames after track click",
      ).toBeLessThanOrEqual(1);
    }
  });
});
