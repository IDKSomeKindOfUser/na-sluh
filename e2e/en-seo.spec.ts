import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

const SITE = "https://na-sluh.vercel.app";
const RECORD = "podkasty-kinopoiska";
const ENGLISH_DESCRIPTION =
  "Something to listen to while your hands are busy: audiobooks, podcasts and YouTube channels in Russian.";
const READY_TIMEOUT_MS = 10_000;
const CYRILLIC = /[\u0400-\u04FF]/;

const PAIRS = [
  { name: "home", ru: "/", en: "/en" },
  { name: "catalog", ru: "/catalog", en: "/en/catalog" },
  { name: "item", ru: `/item/${RECORD}`, en: `/en/item/${RECORD}` },
  { name: "saved", ru: "/saved", en: "/en/saved" },
  { name: "privacy", ru: "/privacy", en: "/en/privacy" },
] as const;

// The home page address is written without the closing slash.
function absolute(path: string): string {
  return path === "/" ? SITE : `${SITE}${path}`;
}

function meta(page: Page, property: string) {
  return page.locator(`meta[property="${property}"]`);
}

async function readAlternates(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')].map(
        (link) => [link.getAttribute("hreflang") ?? "", link.getAttribute("href") ?? ""],
      ),
    ),
  );
}

async function expectAlternates(
  page: Page,
  expected: { ru: string; en: string; "x-default": string },
  label: string,
): Promise<Record<string, string>> {
  await expect(page.locator('link[rel="alternate"][hreflang]'), label).toHaveCount(3);
  const links = await readAlternates(page);
  expect(links, label).toEqual(expected);
  return links;
}

interface SitemapDocument {
  kind: "index" | "urlset";
  locs: string[];
}

function decodeXml(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

async function readSitemap(request: APIRequestContext, path: string): Promise<SitemapDocument> {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  const xml = await response.text();
  const kind = /<sitemapindex[\s>]/.test(xml)
    ? "index"
    : /<urlset[\s>]/.test(xml)
      ? "urlset"
      : null;
  if (kind === null) throw new Error(`${path} is not a sitemap:\n${xml.slice(0, 300)}`);
  const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => decodeXml(match[1] ?? ""));
  return { kind, locs };
}

function englishSitemapAddress(russianAddress: string): string {
  const url = new URL(russianAddress);
  const path = url.pathname === "/" ? "/en" : `/en${url.pathname}`;
  return `${url.origin}${path}${url.search}`;
}

function expectNoEnglishAddresses(locs: string[], label: string): void {
  for (const loc of locs) {
    const path = new URL(loc).pathname;
    expect(path, `${label}: ${loc}`).not.toMatch(/^\/en(\/|$)/);
  }
}

function expectOnlyEnglishAddresses(locs: string[], label: string): void {
  for (const loc of locs) {
    const path = new URL(loc).pathname;
    expect(path === "/en" || path.startsWith("/en/"), `${label}: ${loc}`).toBe(true);
  }
}

async function awaitActiveWorker(page: Page): Promise<string> {
  const scriptUrl = await page.evaluate(async (timeoutMs) => {
    if (!("serviceWorker" in navigator)) {
      throw new Error("Service workers are not available in this browser");
    }
    let timer: number | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        reject(
          new Error(
            `navigator.serviceWorker.ready did not resolve within ${timeoutMs} ms: the site has not registered an active service worker`,
          ),
        );
      }, timeoutMs);
    });
    try {
      const registration = await Promise.race([navigator.serviceWorker.ready, timeout]);
      return registration.active?.scriptURL ?? null;
    } finally {
      if (timer !== undefined) window.clearTimeout(timer);
    }
  }, READY_TIMEOUT_MS);
  if (scriptUrl === null) throw new Error("The service worker registration has no active worker");
  return scriptUrl;
}

test("each language has its own canonical address", async ({ page }) => {
  for (const { name, ru, en } of PAIRS.filter((pair) => pair.name !== "saved")) {
    await page.goto(ru);
    await expect(page.locator('link[rel="canonical"]'), `${name} ru`).toHaveAttribute(
      "href",
      absolute(ru),
    );
    await page.goto(en);
    await expect(page.locator('link[rel="canonical"]'), `${name} en`).toHaveAttribute(
      "href",
      absolute(en),
    );
  }

  for (const [path, expected] of [
    ["/catalog?page=2", absolute("/catalog?page=2")],
    ["/en/catalog?page=2", absolute("/en/catalog?page=2")],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute("href", expected);
  }
});

test("hreflang links are reciprocal and keep the catalogue page number", async ({ page }) => {
  const pages = [
    ...PAIRS,
    { name: "catalog page 2", ru: "/catalog?page=2", en: "/en/catalog?page=2" },
  ];
  for (const { name, ru, en } of pages) {
    const expected = {
      ru: absolute(ru),
      en: absolute(en),
      "x-default": absolute(ru),
    };
    await page.goto(ru);
    const russianLinks = await expectAlternates(page, expected, `${name} ru`);

    await page.goto(en);
    const englishLinks = await expectAlternates(page, expected, `${name} en`);
    expect(englishLinks, `${name} reciprocal`).toEqual(russianLinks);
  }
});

test("filtered catalogue in both languages stays noindex without hreflang links", async ({
  page,
}) => {
  for (const path of [
    "/catalog?topic=games&kind=youtube",
    "/en/catalog?topic=games&kind=youtube",
  ]) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute("content", /noindex/);
    await expect(page.locator('link[rel="alternate"][hreflang]'), path).toHaveCount(0);
  }
});

test("English sitemap mirrors Russian records under /en without Russian addresses", async ({
  request,
}) => {
  const russian = await readSitemap(request, "/sitemap.xml");
  const english = await readSitemap(request, "/en/sitemap.xml");
  expect(english.kind, "/en/sitemap.xml kind").toBe(russian.kind);
  expect(english.locs, "/en/sitemap.xml addresses").toEqual(
    russian.locs.map(englishSitemapAddress),
  );
  expect(russian.locs.length, "/sitemap.xml entries").toBeGreaterThan(0);
  expectNoEnglishAddresses(russian.locs, "/sitemap.xml");
  expectOnlyEnglishAddresses(english.locs, "/en/sitemap.xml");

  if (russian.kind === "index") {
    expect(russian.locs.length, "/sitemap.xml parts").toBeGreaterThan(0);
    for (const [index, russianPart] of russian.locs.entries()) {
      const ruPath = new URL(russianPart).pathname;
      const enPath = `/en${ruPath}`;
      expect(english.locs[index], enPath).toBe(`${SITE}${enPath}`);
      const ruPart = await readSitemap(request, ruPath);
      const enPart = await readSitemap(request, enPath);
      expect(ruPart.kind, ruPath).toBe("urlset");
      expect(enPart.kind, enPath).toBe("urlset");
      expect(enPart.locs, enPath).toEqual(ruPart.locs.map(englishSitemapAddress));
      expectNoEnglishAddresses(ruPart.locs, ruPath);
      expectOnlyEnglishAddresses(enPart.locs, enPath);
    }
  }
});

test("robots.txt names both sitemaps", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  const text = await response.text();
  expect(text).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  expect(text).toContain(`Sitemap: ${SITE}/en/sitemap.xml`);
});

test("English manifest is English and keeps the Russian manifest icons", async ({ request }) => {
  const response = await request.get("/en-manifest.webmanifest");
  expect(response.status()).toBe(200);
  const text = await response.text();
  expect(text).not.toMatch(CYRILLIC);
  const manifest = JSON.parse(text);
  expect(manifest.lang).toBe("en");
  expect(manifest.start_url).toBe("/en");
  expect(manifest.name).toBe("Na Sluh");
  expect(manifest.short_name).toBe("Na Sluh");
  expect(manifest.description).toBe(ENGLISH_DESCRIPTION);

  const russianResponse = await request.get("/manifest.webmanifest");
  expect(russianResponse.status()).toBe(200);
  const russian = await russianResponse.json();
  expect(manifest.icons).toEqual(russian.icons);
  expect(russian.lang).toBe("ru");
  expect(russian.start_url).toBe("/");
  expect(russian.icons).toEqual(
    expect.arrayContaining([expect.objectContaining({ src: "/icon-192.png" })]),
  );
});

test("pages link to the manifest of their language", async ({ page }) => {
  for (const { name, ru, en } of PAIRS) {
    await page.goto(en);
    const englishLink = page.locator('link[rel="manifest"]');
    await expect(englishLink, `${name} en count`).toHaveCount(1);
    const englishHref = await englishLink.getAttribute("href");
    expect(new URL(englishHref ?? "", SITE).href, `${name} en`).toBe(
      `${SITE}/en-manifest.webmanifest`,
    );

    await page.goto(ru);
    const russianLink = page.locator('link[rel="manifest"]');
    await expect(russianLink, `${name} ru count`).toHaveCount(1);
    const russianHref = await russianLink.getAttribute("href");
    expect(new URL(russianHref ?? "", SITE).href, `${name} ru`).toBe(
      `${SITE}/manifest.webmanifest`,
    );
  }
});

test("pages declare their Open Graph language and English links use the English image", async ({
  page,
}) => {
  for (const { name, ru, en } of PAIRS) {
    await page.goto(ru);
    await expect(meta(page, "og:locale"), `${name} ru`).toHaveAttribute("content", "ru_RU");
    await page.goto(en);
    await expect(meta(page, "og:locale"), `${name} en`).toHaveAttribute("content", "en_GB");
  }

  for (const [ru, en] of [
    ["/", "/en"],
    ["/catalog", "/en/catalog"],
  ] as const) {
    await page.goto(ru);
    await expect(meta(page, "og:image"), `ru ${ru}`).toHaveAttribute("content", `${SITE}/og.png`);
    await page.goto(en);
    await expect(meta(page, "og:image"), `en ${en}`).toHaveAttribute("content", /\/og-en\.png$/);
  }
});

test("English link image is a 1200x630 PNG", async ({ request }) => {
  const response = await request.get("/og-en.png");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"] ?? "").toContain("image/png");
  const body = await response.body();
  expect(body.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(body.subarray(12, 16).toString("ascii")).toBe("IHDR");
  expect(body.readUInt32BE(16)).toBe(1200);
  expect(body.readUInt32BE(20)).toBe(630);
});

test("offline /en page speaks English and offers Try again", async ({ page, context }) => {
  await page.goto("/");
  await awaitActiveWorker(page);
  await context.setOffline(true);

  for (const path of ["/en", "/en/catalog"]) {
    await page.goto(path);
    await expect(page.locator("html"), path).toHaveAttribute("lang", "en");
    await expect(page, path).toHaveTitle("No connection — Na Sluh");
    await expect(
      page.getByRole("heading", { level: 1, name: "No connection", exact: true }),
      path,
    ).toBeVisible();
    await expect(
      page.getByText("The page will open when the internet is back.", { exact: true }),
      path,
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Try again", exact: true }), path).toBeVisible();
  }
});
