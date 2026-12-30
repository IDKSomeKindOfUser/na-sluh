import { expect, type Page, test } from "@playwright/test";

const DEFAULT_COLOR = "#086775";

function themeMeta(page: Page) {
  return page.locator('meta[name="theme-color"]');
}

async function readThemeColors(page: Page) {
  return page.evaluate(() => {
    const metas = document.querySelectorAll('meta[name="theme-color"]');
    const content = metas.length === 1 ? (metas[0]?.getAttribute("content") ?? null) : null;
    const probe = document.createElement("span");
    probe.style.color = content ?? "";
    document.body.append(probe);
    const meta = probe.style.color === "" ? null : getComputedStyle(probe).color;
    probe.remove();
    return {
      count: metas.length,
      content,
      meta,
      background: getComputedStyle(document.documentElement).backgroundColor,
    };
  });
}

async function rootBackground(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
}

async function cssColor(page: Page, value: string): Promise<string> {
  return page.evaluate((color) => {
    const probe = document.createElement("span");
    probe.style.color = color;
    document.body.append(probe);
    const computed = getComputedStyle(probe).color;
    probe.remove();
    return computed;
  }, value);
}

async function expectThemeMatchesBackground(page: Page) {
  await expect(themeMeta(page)).toHaveCount(1);
  await expect
    .poll(
      async () => {
        const colors = await readThemeColors(page);
        if (colors.meta === null) {
          return `invalid theme-color content: ${String(colors.content)}`;
        }
        if (colors.meta !== colors.background) {
          return `meta ${colors.meta} (${String(colors.content)}) != background ${colors.background}`;
        }
        return "same";
      },
      { message: "theme-color content equals the colour painted behind the page" },
    )
    .toBe("same");
}

async function homeShownBackground(page: Page) {
  return page.evaluate(() => {
    const pageEl = document.querySelector(".page");
    const raw = pageEl === null ? "" : getComputedStyle(pageEl).getPropertyValue("--bg").trim();
    const probe = document.createElement("span");
    probe.style.color = raw;
    document.body.append(probe);
    const record = probe.style.color === "" ? null : getComputedStyle(probe).color;
    probe.remove();
    return {
      raw,
      record,
      root: getComputedStyle(document.documentElement).backgroundColor,
    };
  });
}

test.afterEach(async ({ page }) => {
  const errors = (await page.consoleMessages())
    .filter((message) => message.type() === "error")
    .map((message) => message.text());
  expect(errors).toEqual([]);
});

test("theme-color matches background on home and follows the colour after Другое", async ({
  page,
}) => {
  await page.goto("/");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  await expect(themeMeta(page)).toHaveCount(1);

  const shown = await homeShownBackground(page);
  const defaultRgb = await cssColor(page, DEFAULT_COLOR);
  expect(shown.record).not.toBeNull();
  if (shown.record !== defaultRgb) {
    await expect
      .poll(async () => ((await readThemeColors(page)).content ?? "").toLowerCase())
      .not.toBe(DEFAULT_COLOR);
  }
  await expectThemeMatchesBackground(page);

  const before = await rootBackground(page);
  const oldTitle = await heading.innerText();
  await page.getByRole("button", { name: "Другое", exact: true }).click();
  await expect(heading).not.toHaveText(oldTitle);
  await expect.poll(() => rootBackground(page)).not.toBe(before);
  await expectThemeMatchesBackground(page);
});

test("theme-color follows the background on an item opened from the catalogue and back", async ({
  page,
}) => {
  await page.goto("/catalog");
  await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();
  await expectThemeMatchesBackground(page);
  const defaultRgb = await cssColor(page, DEFAULT_COLOR);

  const cards = page.getByRole("link").and(page.locator(".patch .block"));
  await expect(cards.first()).toBeVisible();
  const picked = await cards.evaluateAll((nodes, fallback) => {
    const items = nodes.map((node, index) => ({
      index,
      href: node.getAttribute("href"),
      title: node.querySelector("h3")?.textContent?.trim() ?? "",
      bg: getComputedStyle(node).backgroundColor,
    }));
    return items.find((item) => item.href !== null && item.bg !== fallback) ?? null;
  }, defaultRgb);
  if (picked === null) throw new Error("Catalogue has no card with a non-default background");
  const targetHref = picked.href;
  if (targetHref === null) throw new Error("Chosen card has no link");
  expect(picked.title).not.toBe("");

  const loads: string[] = [];
  page.on("load", () => loads.push(page.url()));
  await cards.nth(picked.index).click();
  await expect(page).toHaveURL(targetHref);
  await expect(page.getByRole("heading", { level: 1, name: picked.title })).toBeVisible();
  expect(loads).toEqual([]);
  await expect.poll(() => rootBackground(page)).toBe(picked.bg);
  await expectThemeMatchesBackground(page);

  await page.goBack();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();
  await expect.poll(() => rootBackground(page)).toBe(defaultRgb);
  await expectThemeMatchesBackground(page);
});

test("theme-color matches background on /saved after leaving the coloured home page", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.locator("header").getByRole("link", { name: "Отложенное", exact: true }).click();
  await expect(page).toHaveURL(/\/saved$/);
  await expect(page.getByRole("heading", { level: 1, name: "Отложенное" })).toBeVisible();
  const defaultRgb = await cssColor(page, DEFAULT_COLOR);
  await expect.poll(() => rootBackground(page)).toBe(defaultRgb);
  await expectThemeMatchesBackground(page);
});
