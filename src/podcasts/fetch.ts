/** Downloads one feed with limits, so a strange server cannot hang or flood the run. */

import { isIP } from "node:net";

export const FEED_TIMEOUT_MS = 30_000;
export const FEED_MAX_BYTES = 15 * 1024 * 1024;

const USER_AGENT = "podcast-feed-reader/1.0";
const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * A feed lives on a public domain name: bare IP addresses and local names are refused.
 * A public name that resolves to an internal address is not checked here.
 */
function isInternalHost(hostname: string): boolean {
  const host = hostname.replace(/\.$/, "");
  if (host.startsWith("[") || isIP(host) !== 0) return true;
  return !host.includes(".") || /\.(localhost|local|internal)$/.test(host);
}

function parseHttpsUrl(value: string, base?: string): URL {
  let url: URL;
  try {
    url = base === undefined ? new URL(value) : new URL(value, base);
  } catch {
    throw new Error(`Некорректный адрес ленты: ${value}`);
  }
  if (url.protocol !== "https:") {
    throw new Error(`Лента доступна только по https: ${url.href}`);
  }
  if (isInternalHost(url.hostname)) {
    throw new Error(`Внутренний адрес вместо ленты: ${url.hostname}`);
  }
  return url;
}

function decodeText(bytes: Uint8Array, contentType: string | null): string {
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
  const head = new TextDecoder("latin1").decode(bytes.subarray(start, start + 1024));
  const xml = /^\s*<\?xml[^>]*?\bencoding\s*=\s*["']([^"']+)["']/i.exec(head);
  const header = contentType === null ? null : /charset\s*=\s*["']?([^"';\s]+)/i.exec(contentType);
  const label = xml?.[1] ?? header?.[1] ?? "utf-8";
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

async function readBody(response: Response, timeout: Promise<never>): Promise<string> {
  const lengthHeader = response.headers.get("content-length");
  const declared = lengthHeader === null ? Number.NaN : Number(lengthHeader);
  if (Number.isFinite(declared) && declared > FEED_MAX_BYTES) {
    await response.body?.cancel();
    throw new Error(`Ответ длиннее ${FEED_MAX_BYTES} байт`);
  }

  const body = response.body;
  let bytes: Uint8Array;
  if (body === null) {
    bytes = new Uint8Array(0);
  } else {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), timeout]);
      if (done) break;
      total += value.byteLength;
      if (total > FEED_MAX_BYTES) {
        await reader.cancel();
        throw new Error(`Ответ длиннее ${FEED_MAX_BYTES} байт`);
      }
      chunks.push(value);
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  }

  return decodeText(bytes, response.headers.get("content-type"));
}

/**
 * Only https, also after redirects. Throws on a status other than 2xx, on an answer
 * longer than FEED_MAX_BYTES and after FEED_TIMEOUT_MS.
 */
export async function fetchFeed(url: string, fetcher: typeof fetch = fetch): Promise<string> {
  let current = parseHttpsUrl(url);
  const controller = new AbortController();
  let failTimeout: (error: Error) => void = () => {};
  const timeout = new Promise<never>((_, reject) => {
    failTimeout = reject;
  });
  timeout.catch(() => {});
  const timer = setTimeout(() => {
    controller.abort();
    failTimeout(new Error(`Лента не загрузилась за ${FEED_TIMEOUT_MS} мс`));
  }, FEED_TIMEOUT_MS);

  try {
    for (let redirects = 0; ; ) {
      const response = await Promise.race([
        fetcher(current.href, {
          redirect: "manual",
          headers: { "user-agent": USER_AGENT },
          signal: controller.signal,
        }),
        timeout,
      ]);

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (location === null) {
          throw new Error(`Редирект ${response.status} без Location`);
        }
        if (redirects >= MAX_REDIRECTS) {
          throw new Error(`Слишком много редиректов, больше ${MAX_REDIRECTS}`);
        }
        current = parseHttpsUrl(location, current.href);
        redirects++;
        continue;
      }

      if (response.status < 200 || response.status >= 300) {
        await response.body?.cancel();
        throw new Error(`Сервер ответил статусом ${response.status}`);
      }

      return await readBody(response, timeout);
    }
  } finally {
    clearTimeout(timer);
  }
}
