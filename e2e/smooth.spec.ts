import { expect, type Page, test } from "@playwright/test";
import covers from "../data/covers.json";
import legacy from "../data/legacy-items.json";
import linkFacts from "../data/link-facts.json";
import { type LegacyData, prepareLegacy } from "../src/catalog/legacy";
import { exportShelf, parseShelf } from "../src/marks/marks";
import { SHELF_KEY } from "../src/marks/store";

type Probe = { frames: Promise<unknown> };

/** Watches every frame for `ms` and keeps what `look` says about it. */
async function watch<T>(page: Page, ms: number, look: string, act: () => Promise<void>) {
  await page.evaluate(
    ([time, source]) => {
      const say = new Function(`return (${source})()`) as () => unknown;
      const said: unknown[] = [];
      const probe = window as unknown as Probe;
      probe.frames = new Promise((resolve) => {
        const begun = performance.now();
        said.push(say());
        const step = () => {
          said.push(say());
          if (performance.now() - begun < Number(time)) requestAnimationFrame(step);
          else resolve(said);
        };
        requestAnimationFrame(step);
      });
    },
    [ms, look] as const,
  );
  await act();
  return (await page.evaluate(() => (window as unknown as Probe).frames)) as T[];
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

test("the old record stays on the screen until the circle of the new one covers it", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const keys = page.locator(".key");
  const frames = await watch<{ opening: boolean; old: number; leaks: number }>(
    page,
    1800,
    `() => {
      const art = document.querySelector("main .feature .art");
      const old = [...document.querySelectorAll(".wash > .feature")];
      return {
        opening: (art?.getAnimations() ?? []).length > 0,
        old: old.length,
        leaks: [...document.querySelectorAll(".wash > :not(.wash-layer)")].filter(
          (el) => getComputedStyle(el).isolation !== "isolate",
        ).length,
      };
    }`,
    async () => {
      await keys.nth(4).evaluate((key: HTMLElement) => key.click());
      await page.waitForTimeout(150);
      await keys.nth(0).evaluate((key: HTMLElement) => key.click());
    },
  );
  expect(frames.some((frame) => frame.opening)).toBe(true);
  expect(frames.some((frame) => frame.old > 1)).toBe(true);
  expect(frames.filter((frame) => frame.opening && frame.old === 0)).toEqual([]);
  expect(frames.filter((frame) => frame.leaks > 0)).toEqual([]);
  expect(await page.locator(".wash > *").count()).toBe(0);
});

test("the colour of the main button flows to the new one", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const colours = await watch<string>(
    page,
    900,
    `() => getComputedStyle(document.querySelector(".feature .action .cap")).backgroundColor`,
    () =>
      page
        .locator(".key")
        .nth(0)
        .evaluate((key: HTMLElement) => key.click()),
  );
  expect(new Set(colours).size).toBeGreaterThan(4);
});

test("a filter leaves the cards that stay on the screen", async ({ page }) => {
  await page.goto("/catalog");
  await page.waitForLoadState("networkidle");
  await openFilters(page);
  const before = await page
    .locator(".catalog-results .block")
    .evaluateAll((cards) => cards.map((card) => card.getAttribute("href")));
  const frames = await watch<{ blank: boolean; cards: Record<string, number> }>(
    page,
    1800,
    `() => {
      let blank = false;
      const cards = {};
      for (let el = document.querySelector(".catalog-results"); el; el = el.parentElement) {
        if (Number(getComputedStyle(el).opacity) < 1) blank = true;
      }
      for (const card of document.querySelectorAll(".catalog-results .block:not(.fold-ghost)")) {
        cards[card.getAttribute("href")] = Number(getComputedStyle(card).opacity);
      }
      return { blank, cards };
    }`,
    () =>
      page.locator('select[name="topic"]').evaluate((select: HTMLSelectElement) => {
        select.value = [...select.options].find((option) => option.text === "Игры")?.value ?? "";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }),
  );
  await expect(page).toHaveURL(/topic=/);
  const after = Object.keys(frames.at(-1)?.cards ?? {});
  const stayed = before.filter((href) => href !== null && after.includes(href));
  expect(stayed.length).toBeGreaterThan(0);
  expect(stayed.length).toBeLessThan(before.length);
  expect(frames.filter((frame) => frame.blank)).toEqual([]);
  for (const href of stayed) {
    expect(frames.every((frame) => frame.cards[href ?? ""] === 1)).toBe(true);
  }
});

test("a card that melts never comes back for a frame", async ({ page }) => {
  const slugs = prepareLegacy({ items: legacy, covers, linkFacts } as LegacyData)
    .filter(({ entry }) => entry.status === "published")
    .slice(0, 6)
    .map(({ entry }) => entry);
  const shelf = parseShelf(
    JSON.stringify({ marks: Object.fromEntries(slugs.map(({ slug }) => [slug, "want"])) }),
  );
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    SHELF_KEY,
    exportShelf(shelf),
  ] as const);
  await page.goto("/saved");
  await expect(page.locator(".saved-patch .block")).toHaveCount(6);
  const frames = await watch<Record<string, number>>(
    page,
    1500,
    `() => Object.fromEntries([...document.querySelectorAll("[data-ghost-key]")].map((ghost) => [
      ghost.getAttribute("data-ghost-key"), Number(getComputedStyle(ghost).opacity),
    ]))`,
    () => page.getByLabel("Поиск", { exact: true }).fill(slugs[0]?.title ?? ""),
  );
  let melted = 0;
  for (const slug of new Set(frames.flatMap((frame) => Object.keys(frame)))) {
    const shown = frames.map((frame) => frame[slug]).filter((opacity) => opacity !== undefined);
    melted += 1;
    expect(shown.length).toBeGreaterThan(3);
    for (const [index, opacity] of shown.entries()) {
      expect(opacity).toBeLessThanOrEqual((shown[index - 1] ?? 1) + 0.001);
    }
  }
  expect(melted).toBeGreaterThan(0);
});

test("a control dragged away is let go even where the browser sends no pointercancel", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  // Safari: pointerdown, dragstart, dragend and nothing else.
  const down = await page.locator(".brand").evaluate((brand) => {
    const init = { bubbles: true, isPrimary: true, button: 0, pointerType: "mouse" };
    brand.dispatchEvent(new PointerEvent("pointerdown", init));
    const pressed = brand.hasAttribute("data-down");
    brand.dispatchEvent(new DragEvent("dragstart", { bubbles: true }));
    return [pressed, brand.hasAttribute("data-down")];
  });
  expect(down).toEqual([true, false]);
});

test("the controls slide when the new record is taller or shorter", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  // Every record is the same height, so the test makes the YouTube ones taller to have a slide.
  await page.addStyleTag({
    content: `main .feature:has(a.action[href*="youtube"]) { padding-bottom: 60px; }`,
  });
  let moved = 0;
  const presses = [1, null, null, 2, null, null, 3, 0].map((index) =>
    index === null ? page.locator(".another") : page.locator(".key").nth(index),
  );
  for (const [order, button] of presses.entries()) {
    // The press commits on the next frame; wait for that commit, then stop and step the slide by hand.
    const slide = await button.evaluate(async (el: HTMLElement) => {
      const controls = document.querySelector("main .controls") as HTMLElement;
      const top = () => controls.getBoundingClientRect().top + window.scrollY;
      const before = top();
      el.click();
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve, 0));
      });
      const animation = controls
        .getAnimations()
        .find((found) =>
          (found.effect as KeyframeEffect).getKeyframes().some((frame) => "transform" in frame),
        );
      if (animation === undefined) return { before, after: top(), path: null };
      const timing = (animation.effect as KeyframeEffect).getTiming();
      const delay = Number(timing.delay);
      animation.pause();
      animation.currentTime = delay;
      const from = top();
      animation.currentTime = delay + Number(timing.duration) / 4;
      const between = top();
      animation.finish();
      return { before, after: top(), path: { from, between } };
    });
    await expect(page.locator(".wash > *")).toHaveCount(0);
    const way = Math.abs(slide.after - slide.before);
    if (way < 8) continue;
    moved += 1;
    const label = `press ${order}: ${way}px`;
    expect(slide.path, label).not.toBeNull();
    const from = slide.path?.from ?? Number.NaN;
    const between = slide.path?.between ?? Number.NaN;
    expect(Math.abs(from - slide.before), label).toBeLessThanOrEqual(1);
    expect(between, label).toBeGreaterThan(Math.min(slide.before, slide.after));
    expect(between, label).toBeLessThan(Math.max(slide.before, slide.after));
  }
  const phone = (page.viewportSize()?.width ?? 0) <= 740;
  if (!phone) expect(moved).toBeGreaterThan(0);
});

test("two quick presses never mix the letters of the mark", async ({ page }) => {
  await page.goto("/item/podlodka");
  await page.waitForLoadState("networkidle");
  const mark = page.locator(".marks .mark-want");
  const frames = await watch<{ word: string; top: number; apart: number }>(
    page,
    1100,
    `() => {
      const drum = document.querySelector(".marks .mark-want .drum");
      const word = drum.querySelector(".drum-word");
      const top = word.getBoundingClientRect().top;
      const ghost = drum.querySelector(".drum-ghost").getBoundingClientRect().top;
      const row = drum.querySelector(".drum-ghost").offsetTop;
      const rolls = word.getAnimations().length > 0;
      const from = drum.getBoundingClientRect().top;
      return { word: word.textContent, top: (top - from) / row, apart: rolls ? Math.abs(ghost - top) / row : 1 };
    }`,
    async () => {
      await mark.evaluate((el: HTMLElement) => {
        el.click();
        setTimeout(() => el.click(), 130);
      });
    },
  );
  expect(new Set(frames.map((frame) => frame.word)).size).toBe(2);
  for (const { apart } of frames) expect(apart).toBeGreaterThan(0.9);
  // The word that comes back starts where its letters already are, not from a full row away.
  const second = frames.findLastIndex((frame, i) => frame.word !== frames[i - 1]?.word && i > 0);
  expect(Math.abs(frames[second]?.top ?? 1)).toBeLessThan(0.9);
});

test("every option of a filter fits its list on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/catalog");
  await page.waitForLoadState("networkidle");
  await openFilters(page);
  for (const name of ["topic", "kind", "sitting"]) {
    await page.locator(`select[name="${name}"]`).click();
    const list = page.getByRole("listbox");
    await expect(list).toBeVisible();
    const seen = await list.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return {
        inside: box.left >= 0 && box.right <= window.innerWidth,
        spills: [...el.querySelectorAll('[role="option"]')]
          .filter((option) => option.scrollWidth > option.clientWidth)
          .map((option) => option.textContent),
      };
    });
    expect(seen, name).toEqual({ inside: true, spills: [] });
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
  }
});

test("a card that changes its size keeps its cover in sight", async ({ page }) => {
  await page.goto("/catalog");
  await page.waitForLoadState("networkidle");
  await openFilters(page);
  const look = `() => Object.fromEntries(
    [...document.querySelectorAll(".catalog-results .block")].map((card) => {
      const picture = card.querySelector(".thumb :is(img, .missing)");
      let seen = 1;
      for (let el = picture; el && el !== card.parentElement; el = el.parentElement) {
        seen *= Number(getComputedStyle(el).opacity);
      }
      const box = picture.getBoundingClientRect();
      const x = box.left + box.width / 2 + window.scrollX;
      const y = box.top + box.height / 2 + window.scrollY;
      return [card.getAttribute("href"), { seen, x, y, size: card.offsetWidth + card.offsetHeight }];
    }),
  )`;
  type Look = Record<string, { seen: number; x: number; y: number; size: number }>;
  const start = (await page.evaluate(`(${look})()`)) as Look;
  const frames = await watch<Look>(page, 1500, look, () =>
    page.locator('select[name="topic"]').evaluate((select: HTMLSelectElement) => {
      select.value = [...select.options].find((option) => option.text === "Кино")?.value ?? "";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }),
  );
  const end = frames.at(-1) ?? {};
  const first = frames.find((frame) => Object.keys(end).every((href) => href in frame)) ?? {};
  let resized = 0;
  for (const href of Object.keys(start).filter((key) => key in end)) {
    // Covers are only dimmed to 0.55 while the server answers.
    for (const frame of frames) expect(frame[href]?.seen ?? 1, href).toBeGreaterThan(0.5);
    const [was, now, will] = [start[href], first[href], end[href]];
    if (!was || !now || !will || Math.abs(was.size - will.size) < 4) continue;
    resized += 1;
    const way = Math.hypot(will.x - was.x, will.y - was.y);
    expect(Math.hypot(now.x - was.x, now.y - was.y), href).toBeLessThanOrEqual(way * 0.6 + 2);
  }
  // On a phone the cards of this filter keep their sizes.
  if ((page.viewportSize()?.width ?? 0) > 740) expect(resized).toBeGreaterThan(0);
});
