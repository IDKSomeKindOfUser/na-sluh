import { expect, type Page, test } from "@playwright/test";

const PAGES = ["/", "/catalog", "/saved", "/privacy"];

const english = (path: string) => (path === "/" ? "/en" : `/en${path}`);

async function firstRecord(page: Page): Promise<string> {
  await page.goto("/catalog");
  const href = await page.locator('main a[href^="/item/"]').first().getAttribute("href");
  expect(href).not.toBeNull();
  return href as string;
}

/** Own pages that an English page points to without the prefix. */
async function addressesOutside(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const addresses = [
      ...[...document.querySelectorAll("a[href]")].map((link) => link.getAttribute("href")),
      ...[...document.querySelectorAll("form[action]")].map((form) => form.getAttribute("action")),
    ];
    return addresses.filter((address): address is string => {
      if (address === null || address.startsWith("#") || address.startsWith("?")) return false;
      const url = new URL(address, location.href);
      if (url.origin !== location.origin) return false;
      if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/covers/")) return false;
      // The language switch is the one link that leaves the English pages.
      if (document.querySelector(`a[hreflang="ru"][href="${address}"]`)) return false;
      return !/^\/en(\/|$)/.test(url.pathname);
    });
  });
}

test("Russian and English pages say which language they are in", async ({ page }) => {
  const record = await firstRecord(page);
  for (const path of [...PAGES, record]) {
    const russian = await page.goto(path);
    expect(russian?.status(), path).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");

    const translated = await page.goto(english(path));
    expect(translated?.status(), english(path)).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  }
});

test("English pages link only to English pages", async ({ page }) => {
  const record = await firstRecord(page);
  for (const path of [...PAGES, record, "/en/nothing-here"].map((address) =>
    address.startsWith("/en") ? address : english(address),
  )) {
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    expect(await addressesOutside(page), path).toEqual([]);
  }
});

test("a choice in the address is drawn on the English home page too", async ({ request }) => {
  const title = async (path: string) => {
    const html = await (await request.get(path)).text();
    return /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1]?.replace(/<[^>]+>/g, "");
  };
  for (const query of ["", "?do=train", "?do=sleep&time=120"]) {
    expect(await title(`/en${query}`), query).toBe(await title(`/${query}`));
  }
  expect(await title("/en?do=train")).not.toBe(await title("/en"));
});

test("moving around the English pages stays under /en", async ({ page }) => {
  await page.goto("/en");
  await page.locator('header nav a[href="/en/catalog"]').click();
  await expect(page).toHaveURL(/\/en\/catalog$/);
  await page.locator('input[name="q"]').fill("а");
  await page.locator('input[name="q"]').press("Enter");
  await expect(page).toHaveURL(/\/en\/catalog\?q=/);
  await page.locator('header nav a[href="/en/saved"]').click();
  await expect(page).toHaveURL(/\/en\/saved$/);
  await page.locator("header a.brand").click();
  await expect(page).toHaveURL(/\/en(\?.*)?$/);
});

test("a missing address answers 404 in its own language", async ({ page }) => {
  for (const [path, lang] of [
    ["/nothing-here", "ru"],
    ["/item/nothing-here", "ru"],
    ["/en/nothing-here", "en"],
    ["/en/item/nothing-here", "en"],
    ["/en/a/b/c", "en"],
  ] as const) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test("English pages are cached the same way as Russian ones", async ({ page, request }) => {
  const record = await firstRecord(page);
  for (const path of ["/", "/catalog", record]) {
    const russian = (await request.get(path)).headers();
    const translated = (await request.get(english(path))).headers();
    expect(translated["cache-control"], path).toBe(russian["cache-control"]);
    expect(translated["vercel-cdn-cache-control"], path).toBe(russian["vercel-cdn-cache-control"]);
  }
});
