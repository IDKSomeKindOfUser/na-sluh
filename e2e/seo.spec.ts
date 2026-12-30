import { expect, test } from "@playwright/test";

const SITE = "https://na-sluh.vercel.app";
const RECORD = "podkasty-kinopoiska";
const RECORD_WITHOUT_COVER = "generativnye-neyroseti";

function meta(page: import("@playwright/test").Page, property: string) {
  return page.locator(`meta[property="${property}"]`);
}

test("sitemap lists the catalogue and published records", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  const xml = await response.text();
  expect(xml).toContain("<urlset");
  expect(xml).toContain(`<loc>${SITE}/</loc>`);
  expect(xml).toContain(`<loc>${SITE}/catalog</loc>`);
  expect(xml).toContain(`<loc>${SITE}/item/${RECORD}</loc>`);
});

test("robots allows pages, closes private ones and links the sitemap", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  const text = await response.text();
  expect(text).toContain("User-Agent: *");
  expect(text).toContain("Allow: /");
  expect(text).not.toContain("Disallow: /saved");
  expect(text).toContain("Disallow: /api/");
  expect(text).toContain(`Sitemap: ${SITE}/sitemap.xml`);
});

test("home has canonical, link preview and theme tags", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("На слух");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /^https:\/\/na-sluh\.vercel\.app\/?$/,
  );
  await expect(meta(page, "og:type")).toHaveAttribute("content", "website");
  await expect(meta(page, "og:locale")).toHaveAttribute("content", "ru_RU");
  await expect(meta(page, "og:title")).toHaveAttribute("content", "На слух");
  await expect(meta(page, "og:image")).toHaveAttribute("content", `${SITE}/og.png`);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    "content",
    "summary_large_image",
  );
  // The panel colour follows the record on screen, so it is compared with the painted background.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.color =
          document.querySelector('meta[name="theme-color"]')?.getAttribute("content") ?? "";
        document.body.append(probe);
        const theme = getComputedStyle(probe).color;
        probe.remove();
        return theme === getComputedStyle(document.documentElement).backgroundColor;
      }),
    )
    .toBe(true);
  await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute("href", "/icon-192.png");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    "/icon-192.png",
  );
});

test("record has canonical and its own description and cover image", async ({ page }) => {
  await page.goto(`/item/${RECORD}`);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${SITE}/item/${RECORD}`,
  );
  await expect(meta(page, "og:image")).toHaveAttribute("content", `${SITE}/covers/b88b5f34.webp`);
  const description = await meta(page, "og:description").getAttribute("content");
  expect(description).toContain("Кинопоиск");
  expect(description).toContain("Подкаст");
  expect(description).toContain("Новинки, сериалы и интервью.");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    description ?? "",
  );
});

test("record without a cover falls back to the default link image", async ({ page }) => {
  await page.goto(`/item/${RECORD_WITHOUT_COVER}`);
  await expect(meta(page, "og:image")).toHaveAttribute("content", `${SITE}/og.png`);
});

test("filtered catalogue is noindex with canonical /catalog, page keeps its address", async ({
  page,
}) => {
  await page.goto("/catalog?topic=games&kind=youtube");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${SITE}/catalog`);
  await expect(meta(page, "og:title")).toHaveAttribute("content", "Каталог — На слух");
  await expect(meta(page, "og:image")).toHaveAttribute("content", `${SITE}/og.png`);
  const robots = page.locator('meta[name="robots"]');
  await expect(robots).toHaveAttribute("content", /noindex/);
  await expect(robots).toHaveAttribute("content", /follow/);

  await page.goto("/catalog?page=2");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${SITE}/catalog?page=2`,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
});

test("manifest, icons and default link image answer 200", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  const data = await manifest.json();
  expect(data.name).toBe("На слух");
  expect(data.short_name).toBe("На слух");
  expect(data.lang).toBe("ru");
  expect(data.start_url).toBe("/");
  expect(data.display).toBe("standalone");
  expect(data.background_color).toBe("#086775");
  expect(data.theme_color).toBe("#086775");
  expect(data.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ src: "/icon-192.png", sizes: "192x192" }),
      expect.objectContaining({ src: "/icon-512.png", sizes: "512x512" }),
      expect.objectContaining({
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        purpose: "maskable",
      }),
    ]),
  );

  for (const path of ["/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/og.png"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toContain("image/png");
  }
});

test("the old worker address is replaced by a cleanup worker", async ({ request }) => {
  const response = await request.get("/sw.js");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("javascript");
  const script = await response.text();
  expect(script).toContain("caches.delete");
  expect(script).toContain("registration.unregister");
  expect(script).toContain("client.navigate");
});
