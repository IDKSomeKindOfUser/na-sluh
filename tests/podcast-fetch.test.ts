import { expect, test, vi } from "vitest";
import { FEED_MAX_BYTES, FEED_TIMEOUT_MS, fetchFeed } from "@/podcasts/fetch";

type FetchHandler = (url: string, init: RequestInit | undefined) => Promise<Response>;

function makeFetcher(handler: FetchHandler) {
  const mock = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init),
  );
  return {
    fetcher: mock as unknown as typeof fetch,
    mock,
    calls: () => mock.mock.calls.map(([input, init]) => ({ url: String(input), init })),
  };
}

async function rejectFetch(url: string, fetcher: typeof fetch): Promise<Error> {
  let value: unknown;
  try {
    value = await fetchFeed(url, fetcher);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    const reason = error as Error;
    expect(reason.message).not.toContain("not implemented");
    return reason;
  }
  throw new Error(`ожидалась ошибка, но получен ответ: ${String(value)}`);
}

test("возвращает текст ответа 200, кириллица сохраняется", async () => {
  const { fetcher, calls } = makeFetcher(
    async () => new Response("Привет, мир! Ёлка и подкаст.", { status: 200 }),
  );
  const text = await fetchFeed("https://example.com/feed.xml", fetcher);
  expect(text).toBe("Привет, мир! Ёлка и подкаст.");
  expect(calls().map((call) => call.url)).toEqual(["https://example.com/feed.xml"]);
});

test("отклоняет http, ftp и не-адрес, не вызывая fetcher", async () => {
  for (const url of ["http://example.com/feed", "ftp://example.com/feed", "просто текст"]) {
    const { fetcher, mock } = makeFetcher(async () => new Response("ok", { status: 200 }));
    await rejectFetch(url, fetcher);
    expect(mock).not.toHaveBeenCalled();
  }
});

test("следует редиректам 301, 302, 303, 307 и 308 с относительным Location", async () => {
  for (const status of [301, 302, 303, 307, 308]) {
    const { fetcher, calls } = makeFetcher(async (url) =>
      url === "https://example.com/start"
        ? new Response(null, { status, headers: { location: "/next/feed.xml" } })
        : new Response(`тело ${status}`, { status: 200 }),
    );
    const text = await fetchFeed("https://example.com/start", fetcher);
    expect(text).toBe(`тело ${status}`);
    expect(calls().map((call) => call.url)).toEqual([
      "https://example.com/start",
      "https://example.com/next/feed.xml",
    ]);
    for (const call of calls()) {
      expect(call.init?.redirect).toBe("manual");
    }
  }
});

test("отклоняет редирект на http и не запрашивает его", async () => {
  const { fetcher, calls } = makeFetcher(
    async () =>
      new Response(null, { status: 302, headers: { location: "http://example.com/insecure" } }),
  );
  await rejectFetch("https://example.com/start", fetcher);
  expect(calls()).toHaveLength(1);
});

test("проходит пять редиректов и отклоняет цепочку длиннее пяти", async () => {
  const chainFetcher = (redirects: number) =>
    makeFetcher(async (url) => {
      const step = Number(new URL(url).pathname.slice(1));
      if (step < redirects) {
        return new Response(null, { status: 302, headers: { location: `/${step + 1}` } });
      }
      return new Response("конец", { status: 200 });
    });

  const five = chainFetcher(5);
  expect(await fetchFeed("https://example.com/0", five.fetcher)).toBe("конец");
  expect(five.calls()).toHaveLength(6);

  const endless = makeFetcher(
    async () => new Response(null, { status: 302, headers: { location: "/1" } }),
  );
  await rejectFetch("https://example.com/0", endless.fetcher);
  expect(endless.calls().length).toBeLessThanOrEqual(6);
});

test("отклоняет ответы 404 и 500 и называет статус в сообщении", async () => {
  for (const status of [404, 500]) {
    const { fetcher } = makeFetcher(async () => new Response("ошибка", { status }));
    const error = await rejectFetch("https://example.com/feed", fetcher);
    expect(error.message).toContain(String(status));
  }
});

test("отклоняет ответ длиннее FEED_MAX_BYTES по Content-Length", async () => {
  const { fetcher } = makeFetcher(
    async () =>
      new Response("x", {
        status: 200,
        headers: { "content-length": String(FEED_MAX_BYTES + 1) },
      }),
  );
  await rejectFetch("https://example.com/feed", fetcher);
});

test("отклоняет потоковый ответ без Content-Length длиннее FEED_MAX_BYTES", async () => {
  const chunk = new Uint8Array(1024 * 1024).fill(97);
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent > FEED_MAX_BYTES + chunk.byteLength) {
        controller.close();
        return;
      }
      sent += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  const { fetcher } = makeFetcher(async () => new Response(stream, { status: 200 }));
  await rejectFetch("https://example.com/feed", fetcher);
});

test("отклоняет запрос, который не отвечает дольше FEED_TIMEOUT_MS", async () => {
  // Тест рассчитан на реализацию через setTimeout + AbortController:
  // подменяем таймеры, сдвигаем время на FEED_TIMEOUT_MS и ждём, что signal прервётся.
  vi.useFakeTimers();
  try {
    const { fetcher, calls } = makeFetcher(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) {
            reject(new Error("нет AbortSignal"));
            return;
          }
          if (signal.aborted) {
            reject(new Error("запрос прерван"));
            return;
          }
          signal.addEventListener("abort", () => reject(new Error("запрос прерван")));
        }),
    );
    let pending: Promise<string>;
    try {
      pending = fetchFeed("https://example.com/feed", fetcher);
    } catch (error) {
      pending = Promise.reject(error);
    }
    const outcome = pending.then(
      (text) => ({ ok: true as const, text }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS);
    const settled = await outcome;
    if (settled.ok) {
      throw new Error(`ожидалась ошибка таймаута, получен ответ: ${settled.text}`);
    }
    expect(settled.error).toBeInstanceOf(Error);
    expect((settled.error as Error).message).not.toContain("not implemented");
    expect(calls()[0]?.init?.signal?.aborted).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test("передаёт в fetcher user-agent podcast-feed-reader/1.0", async () => {
  const { fetcher, calls } = makeFetcher(async () => new Response("ok", { status: 200 }));
  await fetchFeed("https://example.com/feed", fetcher);
  const init = calls()[0]?.init;
  expect(new Headers(init?.headers).get("user-agent")).toBe("podcast-feed-reader/1.0");
});

test("передаёт в fetcher AbortSignal", async () => {
  const { fetcher, calls } = makeFetcher(async () => new Response("ok", { status: 200 }));
  await fetchFeed("https://example.com/feed", fetcher);
  const signal = calls()[0]?.init?.signal;
  expect(signal).toBeInstanceOf(AbortSignal);
  expect(signal?.aborted).toBe(false);
});
