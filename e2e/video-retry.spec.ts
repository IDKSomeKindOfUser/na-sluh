import { expect, type Locator, type Page, test } from "@playwright/test";

const VIDEO_BOOK = "/item/piknik-na-obochine";
const IFRAME_API_URL = "https://www.youtube.com/iframe_api";

const FAKE_YT_API = `
(() => {
  const config = Object.assign({ errorCode: 150, readyDelay: 30 }, window.__ytConfig || {});
  window.__ytConfig = config;
  window.__yt = { players: [] };
  function Player(element, options) {
    const node = typeof element === "string" ? document.getElementById(element) : element;
    if (!(node instanceof HTMLElement)) throw new Error("YT.Player needs an element");
    const opts = options || {};
    const events = opts.events || {};
    const record = {
      videoId: typeof opts.videoId === "string" ? opts.videoId : null,
      host: typeof opts.host === "string" ? opts.host : null,
      playerVars: opts.playerVars || null,
      destroyed: false,
    };
    window.__yt.players.push(record);
    const frame = document.createElement("div");
    frame.className = "fake-yt";
    frame.style.display = "block";
    frame.style.width = "100%";
    frame.style.height = "100%";
    frame.style.background = "#101010";
    node.replaceWith(frame);
    const noop = () => {};
    const api = {
      getCurrentTime: () => 0,
      getDuration: () => 0,
      getPlayerState: () => -1,
      playVideo: noop,
      pauseVideo: noop,
      seekTo: noop,
      setPlaybackRate: noop,
      destroy() {
        if (record.destroyed) return;
        record.destroyed = true;
        frame.remove();
      },
    };
    const emit = (name, payload) => {
      const handler = events[name];
      if (typeof handler !== "function") return;
      setTimeout(() => {
        if (record.destroyed) return;
        handler(Object.assign({ target: api }, payload || {}));
      }, 0);
    };
    setTimeout(() => {
      if (record.destroyed) return;
      emit("onReady", {});
      const errorCode = config.errorCode;
      if (errorCode !== null && errorCode !== undefined) {
        setTimeout(() => {
          if (!record.destroyed) emit("onError", { data: Number(errorCode) });
        }, 0);
      }
    }, Number(config.readyDelay) >= 0 ? Number(config.readyDelay) : 30);
    return api;
  }
  window.YT = {
    Player: Player,
    loaded: 1,
    PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
  };
  let notified = false;
  const notify = () => {
    if (notified) return true;
    if (typeof window.onYouTubeIframeAPIReady !== "function") return false;
    notified = true;
    window.onYouTubeIframeAPIReady();
    return true;
  };
  if (!notify()) {
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (notify() || tries > 100) clearInterval(timer);
    }, 10);
  }
})();
`;

async function installYoutube(page: Page): Promise<void> {
  await page.route(
    (url) => /youtube/i.test(url.href),
    async (route) => {
      const address = route.request().url();
      if (address === IFRAME_API_URL) {
        await route.fulfill({
          status: 200,
          contentType: "application/javascript; charset=utf-8",
          body: FAKE_YT_API,
        });
        return;
      }
      await route.abort();
    },
  );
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

function videoDeck(page: Page): Locator {
  return page.getByRole("region", { name: "Плеер YouTube", exact: true });
}

async function expandIfNarrow(page: Page): Promise<void> {
  const expand = videoDeck(page).getByRole("button", { name: "Развернуть плеер", exact: true });
  if (await expand.isVisible()) {
    await expand.click();
    await expect(videoDeck(page)).toHaveClass(/\bexpanded\b/);
  }
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface RetryLook {
  button: Box;
  fills: { tag: string; className: string; background: string; backgroundImage: string }[];
  textBoxes: Box[];
  held: boolean;
}

test("unavailable retry stays an underlined link without a fill on hover", async ({ page }) => {
  await installYoutube(page);
  await page.goto(VIDEO_BOOK);
  await waitForHydration(page);
  await page.evaluate(() => {
    const w = window as unknown as { __ytConfig?: { errorCode?: number | null } };
    w.__ytConfig = { ...(w.__ytConfig ?? {}), errorCode: 150 };
  });
  const button = page.locator("button.book-go").first();
  await expect(button).toBeVisible();
  await button.evaluate((node) => {
    node.scrollIntoView({ block: "center" });
  });
  await button.click();
  const deck = videoDeck(page);
  await expect(deck).toBeVisible();
  await expect(deck).toHaveAttribute("data-state", "unavailable");
  await expect(deck).toHaveAttribute("data-video-error", "150");
  await expandIfNarrow(page);
  const retry = deck.getByRole("button", { name: "Повторить", exact: true });
  await expect(retry).toBeVisible();
  await retry.hover();
  await page.waitForTimeout(600);

  const look = await retry.evaluate((node): RetryLook => {
    const boxOf = (rect: DOMRect): Box => ({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
    const rendered = (element: Element): boolean => {
      for (
        let current: Element | null = element;
        current !== null;
        current = current.parentElement
      ) {
        const style = getComputedStyle(current);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.visibility === "collapse" ||
          Number(style.opacity) === 0
        ) {
          return false;
        }
      }
      return true;
    };
    const fills: RetryLook["fills"] = [];
    for (const element of [node, ...node.querySelectorAll("*")]) {
      if (!rendered(element)) continue;
      const style = getComputedStyle(element);
      const background = style.backgroundColor;
      const backgroundImage = style.backgroundImage;
      const filled =
        (background !== "rgba(0, 0, 0, 0)" && background !== "transparent") ||
        backgroundImage !== "none";
      if (filled) {
        fills.push({
          tag: element.tagName.toLowerCase(),
          className: typeof element.className === "string" ? element.className : "",
          background,
          backgroundImage,
        });
      }
    }
    const textBoxes: Box[] = [];
    const collectText = (parent: Node): void => {
      for (const child of parent.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          if ((child.textContent ?? "").trim() === "") continue;
          const range = document.createRange();
          range.selectNodeContents(child);
          for (const rect of range.getClientRects()) textBoxes.push(boxOf(rect));
        } else if (child instanceof Element && rendered(child)) {
          collectText(child);
        }
      }
    };
    collectText(node);
    return {
      button: boxOf(node.getBoundingClientRect()),
      fills,
      textBoxes,
      held: node.hasAttribute("data-held"),
    };
  });

  expect(look.held, "hover reached the control").toBe(true);
  expect(look.fills, "no background fill on hover").toEqual([]);
  expect(look.button.height).toBeGreaterThanOrEqual(44);
  expect(look.textBoxes.length).toBeGreaterThan(0);
  for (const box of look.textBoxes) {
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
    expect(box.left, "text box left inside button").toBeGreaterThanOrEqual(look.button.left - 0.5);
    expect(box.top, "text box top inside button").toBeGreaterThanOrEqual(look.button.top - 0.5);
    expect(box.right, "text box right inside button").toBeLessThanOrEqual(look.button.right + 0.5);
    expect(box.bottom, "text box bottom inside button").toBeLessThanOrEqual(
      look.button.bottom + 0.5,
    );
  }
  expect(await retry.evaluate((node) => getComputedStyle(node).textDecorationLine)).toContain(
    "underline",
  );
});
