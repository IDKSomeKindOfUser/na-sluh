import {
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Cookie,
  expect,
  type Page,
  test,
} from "@playwright/test";

const BASE_URL = "http://localhost:3100";
const RECORD = "podkasty-kinopoiska";
const PODCAST = "podkast-o-mashinnom-obuchenii";
const EPISODE_7 = "Тестовый выпуск 7";
const AUDIO_ROUTE = "https://example.org/e2e/audio-*.wav";
const PLAYER_KEY = "na-sluh:player:v1";
const ENGLISH_NAME = "EN, English version";
const RUSSIAN_NAME = "RU, русская версия";
const READY_TIMEOUT_MS = 10_000;

const PAIRS = [
  { name: "home", ru: "/", en: "/en", query: "?do=train&time=120" },
  { name: "catalog", ru: "/catalog", en: "/en/catalog", query: "?page=2&q=test" },
  { name: "item", ru: `/item/${RECORD}`, en: `/en/item/${RECORD}`, query: "?from=e2e" },
  { name: "saved", ru: "/saved", en: "/en/saved", query: "?filter=want" },
  { name: "privacy", ru: "/privacy", en: "/en/privacy", query: "?ref=e2e" },
] as const;

const FIRST_VISIT_HEADERS: Record<string, string> = {
  "accept-language": "en-US,en;q=0.9",
  "sec-fetch-dest": "document",
  "sec-fetch-site": "none",
};

interface LanguageContextOptions {
  locale: string;
  languages?: string[];
  acceptLanguage?: string;
  javaScriptEnabled?: boolean;
  serviceWorkers?: "allow" | "block";
}

function resolveBase(baseURL: string | undefined): string {
  return baseURL ?? BASE_URL;
}

async function createLanguageContext(
  browser: Browser,
  baseURL: string | undefined,
  options: LanguageContextOptions,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    locale: options.locale,
    baseURL: resolveBase(baseURL),
    serviceWorkers: options.serviceWorkers ?? "block",
    ...(options.javaScriptEnabled === undefined
      ? {}
      : { javaScriptEnabled: options.javaScriptEnabled }),
  });
  // Chromium builds Accept-Language from `locale` and ignores extraHTTPHeaders, so a list of
  // several languages has to be put into the request on its way out.
  const { acceptLanguage } = options;
  if (acceptLanguage !== undefined) {
    await context.route("**/*", (route) =>
      route.continue({
        headers: { ...route.request().headers(), "accept-language": acceptLanguage },
      }),
    );
  }
  if (options.languages !== undefined) {
    const languages = options.languages;
    await context.addInitScript((list) => {
      Object.defineProperty(Navigator.prototype, "languages", {
        configurable: true,
        get: () => list,
      });
    }, languages);
  }
  return context;
}

function addressKey(raw: string, baseURL: string | undefined): string {
  const url = new URL(raw, resolveBase(baseURL));
  const params = [...url.searchParams.entries()].sort(([a, av], [b, bv]) =>
    `${a}=${av}`.localeCompare(`${b}=${bv}`),
  );
  const search = new URLSearchParams(params).toString();
  return search === "" ? url.pathname : `${url.pathname}?${search}`;
}

function pageAddress(page: Page, baseURL: string | undefined): string {
  return addressKey(page.url(), baseURL);
}

async function expectTemporaryRedirect(
  request: APIRequestContext,
  baseURL: string | undefined,
  path: string,
  headers: Record<string, string>,
  expectedAddress: string,
  label: string,
): Promise<void> {
  const response = await request.get(path, { maxRedirects: 0, headers });
  expect(response.status(), label).toBe(307);
  const location = response.headers().location;
  if (location === undefined) throw new Error(`${label}: redirect has no Location header`);
  expect(addressKey(location, baseURL), label).toBe(addressKey(expectedAddress, baseURL));
}

async function readLanguageCookie(context: BrowserContext): Promise<Cookie | undefined> {
  const cookies = await context.cookies();
  return cookies.find((cookie) => cookie.name === "lang");
}

function switchLink(page: Page, target: "en" | "ru") {
  const name = target === "en" ? ENGLISH_NAME : RUSSIAN_NAME;
  return page.locator("header").getByRole("link", { name, exact: true });
}

async function expectSwitchLink(
  page: Page,
  target: "en" | "ru",
  expectedAddress: string,
  baseURL: string | undefined,
): Promise<void> {
  const name = target === "en" ? ENGLISH_NAME : RUSSIAN_NAME;
  const text = target === "en" ? "EN" : "RU";
  const link = switchLink(page, target);
  await expect(link, `switch to ${target} count`).toHaveCount(1);
  await expect(link, `switch to ${target} visible`).toBeVisible();
  await expect(link, `switch to ${target} name`).toHaveAccessibleName(name);
  await expect(link, `switch to ${target} text`).toHaveText(text);
  await expect(link, `switch to ${target} hreflang`).toHaveAttribute("hreflang", target);
  await expect(link, `switch to ${target} lang`).toHaveAttribute("lang", target);
  // The query may reach the link only after the scripts have started.
  await expect
    .poll(async () => addressKey((await link.getAttribute("href")) ?? "", baseURL), {
      message: `switch to ${target} href`,
    })
    .toBe(addressKey(expectedAddress, baseURL));
  const isLastInHeader = await link.evaluate((node) => {
    const links = [...document.querySelectorAll("header a")];
    return links[links.length - 1] === node;
  });
  expect(isLastInHeader, `switch to ${target} is last in the header`).toBe(true);
}

function expectYearCookie(cookie: Cookie, value: string, label: string): void {
  expect(cookie.value, label).toBe(value);
  expect(cookie.path, label).toBe("/");
  expect(cookie.sameSite, label).toBe("Lax");
  const daysLeft = (cookie.expires - Date.now() / 1000) / (24 * 60 * 60);
  expect(daysLeft, `${label}: days until expiry`).toBeGreaterThan(360);
  expect(daysLeft, `${label}: days until expiry`).toBeLessThan(370);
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

// Rule A and rule B on the redirect layer.

test("rule A sends Russian addresses to English with cookie lang=en and a 307", async ({
  request,
  baseURL,
}) => {
  for (const pair of PAIRS) {
    await expectTemporaryRedirect(
      request,
      baseURL,
      `${pair.ru}${pair.query}`,
      { cookie: "lang=en" },
      `${pair.en}${pair.query}`,
      `rule A ${pair.name}`,
    );
  }
  await expectTemporaryRedirect(
    request,
    baseURL,
    "/catalog?page=2",
    {
      cookie: "lang=en",
      "accept-language": "ru-RU,ru;q=0.9",
      "sec-fetch-dest": "document",
      "sec-fetch-site": "same-origin",
    },
    "/en/catalog?page=2",
    "rule A wins over the browser language and a same-origin request",
  );
});

test("rule A leaves router requests and other language cookies alone", async ({
  request,
  baseURL,
}) => {
  // Next itself may redirect a router request to add its cache key, but never to /en.
  for (const pair of PAIRS) {
    const variants = [
      { cookie: "lang=en", rsc: "1" },
      { ...FIRST_VISIT_HEADERS, cookie: "lang=en", rsc: "1" },
    ];
    for (const headers of variants) {
      const router = await request.get(pair.ru, { maxRedirects: 0, headers });
      const target = new URL(router.headers().location ?? pair.ru, resolveBase(baseURL));
      expect(target.pathname, `rsc ${pair.name}`).toBe(pair.ru);
    }
  }
  const russianCookie = await request.get("/catalog?page=2", {
    maxRedirects: 0,
    headers: { ...FIRST_VISIT_HEADERS, cookie: "lang=ru" },
  });
  expect(russianCookie.status()).toBe(200);
});

test("rule B sends a first visit without Russian to English with a 307 and keeps the query", async ({
  request,
  baseURL,
}) => {
  for (const pair of PAIRS) {
    await expectTemporaryRedirect(
      request,
      baseURL,
      `${pair.ru}${pair.query}`,
      FIRST_VISIT_HEADERS,
      `${pair.en}${pair.query}`,
      `rule B ${pair.name}`,
    );
  }
  for (const acceptLanguage of ["de-DE,de;q=0.9,en;q=0.8", "en-US,en;q=0.9,uk;q=0.8"]) {
    await expectTemporaryRedirect(
      request,
      baseURL,
      "/catalog",
      { ...FIRST_VISIT_HEADERS, "accept-language": acceptLanguage },
      "/en/catalog",
      acceptLanguage,
    );
  }
  const variants: Record<string, string>[] = [
    { "accept-language": "en-US,en;q=0.9", "sec-fetch-dest": "document" },
    {
      "accept-language": "en-US,en;q=0.9",
      "sec-fetch-dest": "document",
      "sec-fetch-site": "cross-site",
    },
    { ...FIRST_VISIT_HEADERS, cookie: "theme=dark" },
  ];
  for (const headers of variants) {
    await expectTemporaryRedirect(
      request,
      baseURL,
      "/catalog",
      headers,
      "/en/catalog",
      JSON.stringify(headers),
    );
  }
});

test("Russian anywhere in Accept-Language keeps the Russian addresses", async ({ request }) => {
  for (const pair of PAIRS) {
    const response = await request.get(`${pair.ru}${pair.query}`, {
      maxRedirects: 0,
      headers: { ...FIRST_VISIT_HEADERS, "accept-language": "en-US,en;q=0.9,ru;q=0.8" },
    });
    expect(response.status(), `en+ru ${pair.name}`).toBe(200);
  }
  for (const acceptLanguage of [
    "ru",
    "ru-RU,ru;q=0.9,en;q=0.8",
    "de-DE,de;q=0.9,ru-RU;q=0.5",
    "en-US,en;q=0.9,Ru;q=0.7",
  ]) {
    const response = await request.get("/catalog?page=2", {
      maxRedirects: 0,
      headers: { ...FIRST_VISIT_HEADERS, "accept-language": acceptLanguage },
    });
    expect(response.status(), acceptLanguage).toBe(200);
  }
});

test("requests without the redirect headers stay on the Russian addresses", async ({ request }) => {
  for (const pair of PAIRS) {
    const plain = await request.get(pair.ru, { maxRedirects: 0 });
    expect(plain.status(), `plain ${pair.name}`).toBe(200);
  }
  const cases: Record<string, string>[] = [
    { "sec-fetch-dest": "document", "sec-fetch-site": "none" },
    { "accept-language": "en-US,en;q=0.9" },
    {
      "accept-language": "en-US,en;q=0.9",
      "sec-fetch-dest": "empty",
      "sec-fetch-site": "none",
    },
    {
      "accept-language": "en-US,en;q=0.9",
      "sec-fetch-dest": "document",
      "sec-fetch-site": "same-origin",
    },
    { ...FIRST_VISIT_HEADERS, cookie: "lang=ru" },
  ];
  for (const [index, headers] of cases.entries()) {
    for (const pair of PAIRS) {
      const response = await request.get(`${pair.ru}${pair.query}`, {
        maxRedirects: 0,
        headers,
      });
      expect(response.status(), `case ${index} ${pair.name}`).toBe(200);
    }
  }
});

test("English addresses stay English even when the cookie asks for Russian", async ({
  request,
}) => {
  const variants: Record<string, string>[] = [
    { cookie: "lang=ru" },
    { cookie: "lang=ru", ...FIRST_VISIT_HEADERS },
    {
      cookie: "lang=ru",
      "accept-language": "ru-RU,ru;q=0.9",
      "sec-fetch-dest": "document",
      "sec-fetch-site": "none",
    },
    {
      "accept-language": "ru-RU,ru;q=0.9",
      "sec-fetch-dest": "document",
      "sec-fetch-site": "none",
    },
  ];
  for (const headers of variants) {
    for (const pair of PAIRS) {
      const response = await request.get(`${pair.en}${pair.query}`, {
        maxRedirects: 0,
        headers,
      });
      expect(response.status(), `${pair.name} ${JSON.stringify(headers)}`).toBe(200);
      expect(
        response.headers().location,
        `${pair.name} ${JSON.stringify(headers)}`,
      ).toBeUndefined();
    }
  }
});

test("a Russian address opened from an English page stays Russian", async ({
  request,
  baseURL,
}) => {
  const from = `${resolveBase(baseURL)}/en/catalog?page=2`;
  for (const pair of PAIRS) {
    const response = await request.get(pair.ru, {
      maxRedirects: 0,
      headers: { cookie: "lang=en", referer: from },
    });
    expect(response.status(), pair.name).toBe(200);
  }
  await expectTemporaryRedirect(
    request,
    baseURL,
    "/catalog",
    { cookie: "lang=en", referer: `${resolveBase(baseURL)}/catalog` },
    "/en/catalog",
    "a Russian referer changes nothing",
  );
});

// First visits in real browser contexts.

test("first visit in a Russian browser keeps the Russian version on all five addresses", async ({
  browser,
  baseURL,
}) => {
  const context = await createLanguageContext(browser, baseURL, {
    locale: "ru-RU",
    languages: ["ru-RU", "ru"],
  });
  const page = await context.newPage();
  try {
    for (const pair of PAIRS) {
      const response = await page.goto(`${pair.ru}${pair.query}`);
      expect(response?.status(), pair.name).toBe(200);
      expect(pageAddress(page, baseURL), pair.name).toBe(
        addressKey(`${pair.ru}${pair.query}`, baseURL),
      );
      await expect(page.locator("html"), pair.name).toHaveAttribute("lang", "ru");
    }
  } finally {
    await context.close();
  }
});

test("first visit in an English or German browser opens the English version on all five addresses", async ({
  browser,
  baseURL,
}) => {
  const setups = [
    { locale: "en-US", languages: ["en-US", "en"] },
    { locale: "de-DE", languages: ["de-DE", "de"] },
  ];
  for (const setup of setups) {
    for (const pair of PAIRS) {
      const context = await createLanguageContext(browser, baseURL, setup);
      try {
        const page = await context.newPage();
        const response = await page.goto(`${pair.ru}${pair.query}`);
        expect(response?.status(), `${setup.locale} ${pair.name}`).toBe(200);
        expect(pageAddress(page, baseURL), `${setup.locale} ${pair.name}`).toBe(
          addressKey(`${pair.en}${pair.query}`, baseURL),
        );
        await expect(page.locator("html"), `${setup.locale} ${pair.name}`).toHaveAttribute(
          "lang",
          "en",
        );
      } finally {
        await context.close();
      }
    }
  }
});

test("first visit in a browser with English and Russian opens the Russian version", async ({
  browser,
  baseURL,
}) => {
  const context = await createLanguageContext(browser, baseURL, {
    locale: "en-US",
    languages: ["en-US", "en", "ru"],
    acceptLanguage: "en-US,en;q=0.9,ru;q=0.8",
  });
  const page = await context.newPage();
  try {
    for (const pair of PAIRS) {
      await context.clearCookies();
      const response = await page.goto(`${pair.ru}${pair.query}`);
      expect(response?.status(), pair.name).toBe(200);
      expect(pageAddress(page, baseURL), pair.name).toBe(
        addressKey(`${pair.ru}${pair.query}`, baseURL),
      );
      await expect(page.locator("html"), pair.name).toHaveAttribute("lang", "ru");
    }
  } finally {
    await context.close();
  }
});

test("an /en address stays English when the language cookie asks for Russian", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ locale: "ru-RU", baseURL: resolveBase(baseURL) });
  await context.addCookies([{ name: "lang", value: "ru", url: resolveBase(baseURL) }]);
  const page = await context.newPage();
  try {
    for (const pair of PAIRS) {
      const response = await page.goto(`${pair.en}${pair.query}`);
      expect(response?.status(), pair.name).toBe(200);
      expect(pageAddress(page, baseURL), pair.name).toBe(
        addressKey(`${pair.en}${pair.query}`, baseURL),
      );
      await expect(page.locator("html"), pair.name).toHaveAttribute("lang", "en");
    }
  } finally {
    await context.close();
  }
});

// Second visits, cookies and the service worker.

test("a second visit through the service worker follows the saved language cookie", async ({
  browser,
  baseURL,
}) => {
  const context = await createLanguageContext(browser, baseURL, {
    locale: "en-US",
    languages: ["en-US", "en"],
    serviceWorkers: "allow",
  });
  const page = await context.newPage();
  try {
    const first = await page.goto("/");
    expect(first?.status()).toBe(200);
    expect(pageAddress(page, baseURL)).toBe("/en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect.poll(async () => (await readLanguageCookie(context))?.value).toBe("en");
    await awaitActiveWorker(page);

    const second = await page.goto("/catalog?page=2");
    expect(second?.status()).toBe(200);
    expect(pageAddress(page, baseURL)).toBe("/en/catalog?page=2");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

    await context.clearCookies();
    const third = await page.goto("/catalog");
    expect(third?.status()).toBe(200);
    expect(pageAddress(page, baseURL)).toBe("/catalog");
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  } finally {
    await context.close();
  }
});

test("the English page sets the language cookie only without Russian and without an old cookie", async ({
  browser,
  baseURL,
}) => {
  const english = await createLanguageContext(browser, baseURL, {
    locale: "en-US",
    languages: ["en-US", "en"],
  });
  try {
    const page = await english.newPage();
    await page.goto("/en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect.poll(async () => (await readLanguageCookie(english))?.value).toBe("en");
    const cookie = await readLanguageCookie(english);
    if (cookie === undefined) throw new Error("The English page did not set the lang cookie");
    expect(cookie.path).toBe("/");
  } finally {
    await english.close();
  }

  const setups = [
    {
      label: "Russian only",
      locale: "ru-RU",
      languages: ["ru-RU", "ru"],
      acceptLanguage: undefined,
    },
    {
      label: "English then Russian",
      locale: "en-US",
      languages: ["en-US", "en", "ru"],
      acceptLanguage: "en-US,en;q=0.9,ru;q=0.8",
    },
  ];
  for (const setup of setups) {
    const context = await createLanguageContext(browser, baseURL, {
      locale: setup.locale,
      languages: setup.languages,
      ...(setup.acceptLanguage === undefined ? {} : { acceptLanguage: setup.acceptLanguage }),
    });
    try {
      const page = await context.newPage();
      await page.goto("/en");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(300);
      expect(await readLanguageCookie(context), setup.label).toBeUndefined();
      await page.goto("/catalog");
      expect(pageAddress(page, baseURL), setup.label).toBe("/catalog");
      await expect(page.locator("html"), setup.label).toHaveAttribute("lang", "ru");
    } finally {
      await context.close();
    }
  }

  const chosen = await createLanguageContext(browser, baseURL, {
    locale: "en-US",
    languages: ["en-US", "en"],
  });
  try {
    await chosen.addCookies([{ name: "lang", value: "ru", url: resolveBase(baseURL) }]);
    const page = await chosen.newPage();
    await page.goto("/en");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(300);
    expect((await readLanguageCookie(chosen))?.value).toBe("ru");
  } finally {
    await chosen.close();
  }
});

// The header switch.

test("the header switch is last and names the other language on all five addresses", async ({
  page,
  context,
  baseURL,
}) => {
  for (const pair of PAIRS) {
    await context.clearCookies();
    await page.goto(pair.ru);
    await expectSwitchLink(page, "en", pair.en, baseURL);
    await context.clearCookies();
    await page.goto(pair.en);
    await expectSwitchLink(page, "ru", pair.ru, baseURL);
  }
});

test("the switch opens the same screen with the same query", async ({ page, context, baseURL }) => {
  for (const pair of PAIRS) {
    const ruAddress = `${pair.ru}${pair.query}`;
    const enAddress = `${pair.en}${pair.query}`;
    await context.clearCookies();
    await page.goto(ruAddress);
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    await expectSwitchLink(page, "en", enAddress, baseURL);
    await switchLink(page, "en").click();
    await expect.poll(() => pageAddress(page, baseURL)).toBe(addressKey(enAddress, baseURL));
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await expectSwitchLink(page, "ru", ruAddress, baseURL);
    await switchLink(page, "ru").click();
    await expect.poll(() => pageAddress(page, baseURL)).toBe(addressKey(ruAddress, baseURL));
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  }
});

test("the switch reloads the page and stores the language cookie for a year", async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto("/catalog?page=2");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await page.evaluate(() => {
    (window as unknown as { __languageMark?: string }).__languageMark = "kept";
  });
  await expectSwitchLink(page, "en", "/en/catalog?page=2", baseURL);
  await switchLink(page, "en").click();
  await expect.poll(() => pageAddress(page, baseURL)).toBe("/en/catalog?page=2");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  const enMark = await page.evaluate(
    () => (window as unknown as { __languageMark?: string }).__languageMark,
  );
  expect(enMark, "full page load to English").toBeUndefined();
  const enCookie = await readLanguageCookie(context);
  if (enCookie === undefined) throw new Error("Switching to English did not set the lang cookie");
  expectYearCookie(enCookie, "en", "switch to English");

  await page.evaluate(() => {
    (window as unknown as { __languageMark?: string }).__languageMark = "kept";
  });
  await expectSwitchLink(page, "ru", "/catalog?page=2", baseURL);
  await switchLink(page, "ru").click();
  await expect.poll(() => pageAddress(page, baseURL)).toBe("/catalog?page=2");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  const ruMark = await page.evaluate(
    () => (window as unknown as { __languageMark?: string }).__languageMark,
  );
  expect(ruMark, "full page load to Russian").toBeUndefined();
  const ruCookie = await readLanguageCookie(context);
  if (ruCookie === undefined) throw new Error("Switching to Russian did not set the lang cookie");
  expectYearCookie(ruCookie, "ru", "switch to Russian");
});

test("the switch target is at least 44 by 44 pixels at 375 and 1440", async ({ page }) => {
  for (const path of ["/", "/en"]) {
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto(path);
      const link = switchLink(page, path === "/" ? "en" : "ru");
      await expect(link, `${path} ${width}`).toBeVisible();
      const box = await link.boundingBox();
      expect(box, `${path} ${width}`).not.toBeNull();
      if (box === null) continue;
      expect(box.width, `${path} ${width} width`).toBeGreaterThanOrEqual(43.99);
      expect(box.height, `${path} ${width} height`).toBeGreaterThanOrEqual(43.99);
    }
  }
});

test("the switch link works without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, locale: "ru-RU", baseURL });
  const page = await context.newPage();
  try {
    await page.goto("/catalog?page=2");
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    const toEnglish = switchLink(page, "en");
    await expect(toEnglish).toHaveAttribute("hreflang", "en");
    await toEnglish.click();
    await expect.poll(() => pageAddress(page, baseURL)).toBe("/en/catalog?page=2");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const toRussian = switchLink(page, "ru");
    await expect(toRussian).toHaveAttribute("hreflang", "ru");
    await toRussian.click();
    await expect.poll(() => pageAddress(page, baseURL)).toBe("/catalog?page=2");
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  } finally {
    await context.close();
  }
});

test("the home switch keeps the chosen activity without JavaScript", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, locale: "ru-RU", baseURL });
  const page = await context.newPage();
  try {
    await page.goto("/en?do=train&pieces=1");
    await expectSwitchLink(page, "ru", "/?do=train&pieces=1", baseURL);
  } finally {
    await context.close();
  }
});

// Audio playing at the moment of the switch.

/** Two minutes of quiet mono 8-bit PCM, so the episode does not run out during a test. */
function makeLongWav(): Buffer {
  const rate = 8000;
  const samples = rate * 120;
  const buffer = Buffer.alloc(44 + samples);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples, 40);
  for (let i = 0; i < samples; i += 1) {
    buffer.writeUInt8(128 + Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 36), 44 + i);
  }
  return buffer;
}

const LONG_WAV = makeLongWav();

async function serveAudio(page: Page): Promise<void> {
  const body = LONG_WAV;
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

async function waitForHydration(page: Page): Promise<void> {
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

function episodeRow(page: Page, title: string) {
  return page.locator("section.fresh li.fresh-row").filter({ hasText: title });
}

async function deckPosition(page: Page): Promise<number> {
  return page
    .locator(".deck-clock input[type=range]")
    .evaluate((node) => (node as HTMLInputElement).valueAsNumber);
}

test("switching while audio plays saves the position and resumes it in the other language", async ({
  page,
  baseURL,
}) => {
  await serveAudio(page);
  await page.goto(`/item/${PODCAST}`);
  await waitForHydration(page);
  const play = episodeRow(page, EPISODE_7).locator("button.fresh-play");
  await expect(play).toHaveAttribute("aria-label", `Слушать: ${EPISODE_7}`);
  await play.click();
  const deck = page.locator(".deck");
  await expect(deck).toBeVisible();
  await expect(play).toHaveAttribute("aria-label", `Пауза: ${EPISODE_7}`);
  await expect
    .poll(
      async () => Number(await page.locator(".deck-clock input[type=range]").getAttribute("max")),
      {
        timeout: 8000,
      },
    )
    .toBeGreaterThanOrEqual(119);

  await deck.getByRole("button", { name: "Вперёд на 30 секунд", exact: true }).click();
  await expect.poll(() => deckPosition(page)).toBeGreaterThanOrEqual(28);
  await expect(deck.getByRole("button", { name: "Пауза", exact: true })).toBeVisible();
  const before = await deckPosition(page);

  await expectSwitchLink(page, "en", `/en/item/${PODCAST}`, baseURL);
  await switchLink(page, "en").click();
  await expect.poll(() => pageAddress(page, baseURL)).toBe(`/en/item/${PODCAST}`);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(".deck")).toHaveCount(0);

  const stored = await page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return 0;
    const data = JSON.parse(raw) as { positions?: Record<string, { at: number }> };
    let best = 0;
    for (const record of Object.values(data.positions ?? {})) {
      best = Math.max(best, record.at);
    }
    return best;
  }, PLAYER_KEY);
  expect(stored).toBeGreaterThanOrEqual(28);
  expect(stored).toBeGreaterThanOrEqual(before - 1);
  expect(stored).toBeLessThanOrEqual(before + 6);

  await waitForHydration(page);
  const englishPlay = episodeRow(page, EPISODE_7).locator("button.fresh-play");
  await expect(englishPlay).toHaveAttribute("aria-label", `Listen: ${EPISODE_7}`);
  await englishPlay.click();
  await expect(page.locator(".deck")).toBeVisible();
  await expect(englishPlay).toHaveAttribute("aria-label", `Pause: ${EPISODE_7}`);
  await expect
    .poll(() => deckPosition(page), { timeout: 8000 })
    .toBeGreaterThanOrEqual(Math.floor(stored) - 2);
  await expect.poll(() => deckPosition(page)).toBeLessThanOrEqual(Math.floor(stored) + 12);
});

// The privacy pages tell about the language cookie.

test("/privacy and /en/privacy mention the lang cookie", async ({ page }) => {
  await page.goto("/privacy");
  const russian = await page.locator("main p").allTextContents();
  expect(
    russian.some((text) => /язык/i.test(text) && /cookie/i.test(text) && /\blang\b/.test(text)),
    "Russian privacy text names the lang cookie",
  ).toBe(true);

  await page.goto("/en/privacy");
  const english = await page.locator("main p").allTextContents();
  expect(
    english.some((text) => /language/i.test(text) && /cookie/i.test(text) && /\blang\b/.test(text)),
    "English privacy text names the lang cookie",
  ).toBe(true);
});
