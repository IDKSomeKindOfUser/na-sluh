import { expect, type Page, test } from "@playwright/test";

const READY_TIMEOUT_MS = 10_000;
const OFFLINE_SCRIPT = "/offline-sw.js";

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

function retryLink(page: Page) {
  return page.getByRole("link", { name: "Повторить", exact: true });
}

test("offline page is shown when the network is lost and retry opens the catalogue", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await awaitActiveWorker(page);
  await context.setOffline(true);
  await page.goto("/catalog");

  await expect(page.getByRole("heading", { name: "Нет сети", exact: true })).toBeVisible();
  await expect(
    page.getByText("Страница откроется, когда появится интернет.", { exact: true }),
  ).toBeVisible();
  const retry = retryLink(page);
  await expect(retry).toBeVisible();
  const box = await retry.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  await context.setOffline(false);
  await retry.click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByRole("heading", { level: 1, name: "Каталог" })).toBeVisible();
  await expect(page).toHaveTitle("Каталог — На слух");
});

test("active worker is offline-sw.js and removes a cache created before activation", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!("serviceWorker" in navigator)) return;
    const container = navigator.serviceWorker;
    const original = container.register.bind(container);
    container.register = async (scriptURL, options) => {
      const cache = await caches.open("ns-old");
      await cache.put(
        "/old-page",
        new Response("old page", { headers: { "content-type": "text/html" } }),
      );
      const flag = globalThis as typeof globalThis & { __e2eOldCacheSeeded?: boolean };
      flag.__e2eOldCacheSeeded = true;
      return original(scriptURL, options);
    };
  });

  await page.goto("/");
  const scriptUrl = await awaitActiveWorker(page);
  expect(scriptUrl.endsWith(OFFLINE_SCRIPT)).toBe(true);
  const seeded = await page.evaluate(() => {
    const flag = globalThis as typeof globalThis & { __e2eOldCacheSeeded?: boolean };
    return flag.__e2eOldCacheSeeded === true;
  });
  expect(seeded).toBe(true);
  await expect
    .poll(async () => page.evaluate(async () => (await caches.keys()).includes("ns-old")))
    .toBe(false);
});
