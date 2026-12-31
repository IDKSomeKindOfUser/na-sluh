import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { channelRef, freshVideos, type Video } from "@/youtube/channel";

const API_KEY = "AIzaSyTEST_SECRET_KEY_12345";
const CHANNEL_ID = "UC_x5XG1OV2P6uZZ5FSM9Ttw";
const UPLOADS_ID = "UU_x5XG1OV2P6uZZ5FSM9Ttw";

type Endpoint = "channels" | "playlistItems" | "videos";
type Route = (url: URL, init?: RequestInit) => Response | Promise<Response>;

interface ChannelResource {
  id?: string;
  contentDetails?: {
    relatedPlaylists?: {
      uploads?: string;
    };
  };
}

interface ChannelListResponse {
  kind?: string;
  pageInfo?: {
    totalResults?: number;
    resultsPerPage?: number;
  };
  items: ChannelResource[];
}

interface PlaylistItem {
  snippet?: {
    title?: string;
    publishedAt?: string;
    position?: number;
    resourceId?: {
      videoId?: string;
    };
  };
  contentDetails?: {
    videoId?: string;
    videoPublishedAt?: string;
  };
  status?: {
    privacyStatus?: string;
  };
}

interface PlaylistItemsResponse {
  kind?: string;
  pageInfo?: {
    totalResults?: number;
    resultsPerPage?: number;
  };
  items: PlaylistItem[];
}

interface VideoResource {
  id?: string;
  contentDetails?: {
    duration?: string;
  };
}

interface VideoListResponse {
  kind?: string;
  pageInfo?: {
    totalResults?: number;
    resultsPerPage?: number;
  };
  items: VideoResource[];
}

interface ApiCall {
  url: URL;
  init: RequestInit | undefined;
}

function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(`tests/fixtures/${name}`, "utf8")) as T;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function callUrl(input: RequestInfo | URL): URL {
  if (typeof input === "string") return new URL(input);
  if (input instanceof URL) return new URL(input.href);
  return new URL(input.url);
}

function makeFetcher(handler: (url: URL, init?: RequestInit) => Promise<Response>) {
  const mock = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    handler(callUrl(input), init),
  );
  return {
    fetcher: mock as unknown as typeof fetch,
    mock,
    calls: (): ApiCall[] => mock.mock.calls.map(([input, init]) => ({ url: callUrl(input), init })),
  };
}

function makeYoutubeFetch(overrides: Partial<Record<Endpoint, Route>> = {}) {
  const routes: Record<Endpoint, Route> = {
    channels: () => jsonResponse(fixture<ChannelListResponse>("youtube-channels.json")),
    playlistItems: () =>
      jsonResponse(fixture<PlaylistItemsResponse>("youtube-playlist-items.json")),
    videos: () => jsonResponse(fixture<VideoListResponse>("youtube-videos.json")),
    ...overrides,
  };
  return makeFetcher(async (url, init) => {
    const endpoint = url.pathname.split("/").pop();
    if (endpoint === "channels" || endpoint === "playlistItems" || endpoint === "videos") {
      return routes[endpoint](url, init);
    }
    throw new Error(`неожиданный адрес API: ${url.href}`);
  });
}

function requestAt(calls: ApiCall[], index: number): ApiCall {
  const call = calls[index];
  if (!call) throw new Error(`нет запроса №${index + 1}`);
  return call;
}

function expectApiCall(call: ApiCall, endpoint: Endpoint): URL {
  expect(call.url.protocol).toBe("https:");
  expect(call.url.hostname).toBe("www.googleapis.com");
  expect(call.url.pathname).toBe(`/youtube/v3/${endpoint}`);
  expect(call.url.searchParams.get("key")).toBe(API_KEY);
  return call.url;
}

function listParam(url: URL, name: string): string[] {
  return (url.searchParams.get(name) ?? "").split(",").filter(Boolean);
}

test.each([
  ["https://www.youtube.com/@Name", { handle: "@Name" }],
  ["https://www.youtube.com/@Name/videos", { handle: "@Name" }],
  ["https://youtube.com/@Name", { handle: "@Name" }],
  ["https://youtube.com/@Name/videos", { handle: "@Name" }],
  ["https://www.youtube.com/@%D0%AE%D0%B4", { handle: "@Юд" }],
  ["https://www.youtube.com/@%D0%AE%D0%B4/videos", { handle: "@Юд" }],
  ["https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw", { channelId: CHANNEL_ID }],
  ["https://youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw", { channelId: CHANNEL_ID }],
] as const)("channelRef разбирает адрес канала %s", (url, expected) => {
  expect(channelRef(url)).toEqual(expected);
});

test.each([
  "https://www.youtube.com/results?search_query=java",
  "https://www.youtube.com/@name/search?query=java",
  "https://www.youtube.com/playlist?list=PL123",
  "https://www.youtube.com/@Name/playlists",
  "https://www.youtube.com/c/name",
  "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "https://youtu.be/dQw4w9WgXcQ",
  "https://example.com/@Name",
  "https://www.youtube.com.evil.example/@Name",
  "http://www.youtube.com/@Name",
  "http://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw",
  "ftp://www.youtube.com/@Name",
  "www.youtube.com/@Name",
  "просто текст",
  "",
])("channelRef возвращает null для %s", (url) => {
  expect(channelRef(url)).toBeNull();
});

test("freshVideos: по handle делает три запроса к API, передаёт ключ и параметры", async () => {
  const api = makeYoutubeFetch();
  await freshVideos({ handle: "@Name" }, { apiKey: API_KEY, fetch: api.fetcher });
  const calls = api.calls();

  expect(calls).toHaveLength(3);

  const channelsUrl = expectApiCall(requestAt(calls, 0), "channels");
  expect(channelsUrl.searchParams.get("part")).toBe("contentDetails");
  expect(channelsUrl.searchParams.get("forHandle")).toBe("@Name");
  expect(channelsUrl.searchParams.get("id")).toBeNull();

  const playlistUrl = expectApiCall(requestAt(calls, 1), "playlistItems");
  expect(listParam(playlistUrl, "part")).toEqual(
    expect.arrayContaining(["snippet", "contentDetails", "status"]),
  );
  expect(playlistUrl.searchParams.get("playlistId")).toBe(UPLOADS_ID);
  expect(playlistUrl.searchParams.get("maxResults")).toBe("25");

  const videosUrl = expectApiCall(requestAt(calls, 2), "videos");
  expect(listParam(videosUrl, "part")).toContain("contentDetails");

  const playlist = fixture<PlaylistItemsResponse>("youtube-playlist-items.json");
  const publicIds = playlist.items
    .filter((item) => item.status?.privacyStatus === "public")
    .map((item) => item.contentDetails?.videoId)
    .filter((id): id is string => Boolean(id));
  const requestedIds = listParam(videosUrl, "id");
  expect(requestedIds.length).toBeGreaterThan(0);
  expect(requestedIds).toEqual(expect.arrayContaining(publicIds));
});

test("freshVideos: по channelId запрашивает channels с id", async () => {
  const api = makeYoutubeFetch();
  const videos = await freshVideos(
    { channelId: CHANNEL_ID },
    { apiKey: API_KEY, fetch: api.fetcher },
  );
  const calls = api.calls();

  expect(videos).toHaveLength(5);
  expect(calls).toHaveLength(3);
  const channelsUrl = expectApiCall(requestAt(calls, 0), "channels");
  expect(channelsUrl.searchParams.get("part")).toBe("contentDetails");
  expect(channelsUrl.searchParams.get("id")).toBe(CHANNEL_ID);
  expect(channelsUrl.searchParams.get("forHandle")).toBeNull();
});

test("freshVideos: пять самых новых по contentDetails.videoPublishedAt, поля и ссылка", async () => {
  const api = makeYoutubeFetch();
  const videos = await freshVideos({ handle: "@Name" }, { apiKey: API_KEY, fetch: api.fetcher });

  const expected: Video[] = [
    {
      id: "aB3dE5fG7hJ",
      title: "Как устроена типографика",
      url: "https://www.youtube.com/watch?v=aB3dE5fG7hJ",
      publishedAt: "2026-12-20T10:00:00Z",
      durationSeconds: 3723,
    },
    {
      id: "bC2dE4fG6hI",
      title: "Три минуты и одна секунда",
      url: "https://www.youtube.com/watch?v=bC2dE4fG6hI",
      publishedAt: "2026-12-19T08:15:00Z",
      durationSeconds: 181,
    },
    {
      id: "kL9mN1pQ3rS",
      title: "Долгий выпуск про горы",
      url: "https://www.youtube.com/watch?v=kL9mN1pQ3rS",
      publishedAt: "2026-12-18T09:30:00Z",
      durationSeconds: 93600,
    },
    {
      id: "rS4tU6vW8xY",
      title: "Восемь минут о музыке",
      url: "https://www.youtube.com/watch?v=rS4tU6vW8xY",
      publishedAt: "2026-12-17T11:05:00Z",
      durationSeconds: 480,
    },
    {
      id: "pQ3rS5tU7vW",
      title: "Двенадцать минут о кино",
      url: "https://www.youtube.com/watch?v=pQ3rS5tU7vW",
      publishedAt: "2026-12-16T13:40:00Z",
      durationSeconds: 754,
    },
  ];

  expect(videos).toEqual(expected);
});

test("freshVideos: пропускает непубличные, Shorts до 180 секунд, P0D и отсутствующие в videos", async () => {
  const api = makeYoutubeFetch();
  const videos = await freshVideos({ handle: "@Name" }, { apiKey: API_KEY, fetch: api.fetcher });
  const ids = videos.map((video) => video.id);

  expect(ids).not.toContain("zA1bC3dE5fG"); // private
  expect(ids).not.toContain("jK8lM0nO2pQ"); // unlisted
  expect(ids).not.toContain("tU5vW7xY9zA"); // PT45S
  expect(ids).not.toContain("dE7fG9hI1jK"); // ровно 180 секунд
  expect(ids).not.toContain("hI7jK9lM1nO"); // P0D, премьера
  expect(ids).not.toContain("vW1xY3zA5bC"); // нет в ответе videos
  expect(ids).toEqual(["aB3dE5fG7hJ", "bC2dE4fG6hI", "kL9mN1pQ3rS", "rS4tU6vW8xY", "pQ3rS5tU7vW"]);
});

test("freshVideos: если channels вернул пустой список, возвращает [] после одного запроса", async () => {
  const channels = fixture<ChannelListResponse>("youtube-channels.json");
  channels.items = [];
  channels.pageInfo = { totalResults: 0, resultsPerPage: 5 };
  const api = makeYoutubeFetch({ channels: () => jsonResponse(channels) });

  const videos = await freshVideos({ handle: "@missing" }, { apiKey: API_KEY, fetch: api.fetcher });

  expect(videos).toEqual([]);
  const calls = api.calls();
  expect(calls).toHaveLength(1);
  expectApiCall(requestAt(calls, 0), "channels");
});

test("freshVideos: если в плейлисте загрузок нет видео, возвращает [] и не запрашивает videos", async () => {
  const playlist = fixture<PlaylistItemsResponse>("youtube-playlist-items.json");
  playlist.items = [];
  playlist.pageInfo = { totalResults: 0, resultsPerPage: 25 };
  const api = makeYoutubeFetch({ playlistItems: () => jsonResponse(playlist) });

  const videos = await freshVideos({ handle: "@Name" }, { apiKey: API_KEY, fetch: api.fetcher });

  expect(videos).toEqual([]);
  const calls = api.calls();
  expect(calls).toHaveLength(2);
  expectApiCall(requestAt(calls, 0), "channels");
  expectApiCall(requestAt(calls, 1), "playlistItems");
});

test("freshVideos: без uploads в канале возвращает [] без запроса playlistItems и videos", async () => {
  for (const uploads of [undefined, ""] as const) {
    const channels = fixture<ChannelListResponse>("youtube-channels.json");
    const channel = channels.items[0];
    if (!channel) throw new Error("в фикстуре нет канала");
    channel.contentDetails = {
      relatedPlaylists: uploads === undefined ? {} : { uploads },
    };
    const api = makeYoutubeFetch({ channels: () => jsonResponse(channels) });

    const videos = await freshVideos({ handle: "@Name" }, { apiKey: API_KEY, fetch: api.fetcher });

    expect(videos).toEqual([]);
    const calls = api.calls();
    expect(calls).toHaveLength(1);
    expectApiCall(requestAt(calls, 0), "channels");
  }
});

test.each([
  ["channels", 403, 1],
  ["playlistItems", 500, 2],
  ["videos", 503, 3],
] as const)("freshVideos: ответ %s со статусом %i отклоняет промис без утечки ключа", async (endpoint, status, expectedCalls) => {
  const overrides: Partial<Record<Endpoint, Route>> = {};
  overrides[endpoint] = () => new Response("ошибка API", { status });
  const api = makeYoutubeFetch(overrides);

  let caught: unknown;
  try {
    await freshVideos({ handle: "@Name" }, { apiKey: API_KEY, fetch: api.fetcher });
  } catch (error) {
    caught = error;
  }

  expect(caught).toBeInstanceOf(Error);
  if (!(caught instanceof Error)) throw new Error("ожидалась ошибка");
  expect(caught.message).toContain(String(status));
  expect(caught.message).not.toContain(API_KEY);
  expect(api.calls()).toHaveLength(expectedCalls);
});
