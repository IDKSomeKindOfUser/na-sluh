/** YouTube channel links and its five newest public videos through the Data API. */

export interface Video {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  durationSeconds: number;
}

export type ChannelRef = { handle: string } | { channelId: string };

export interface FreshVideosOptions {
  apiKey: string;
  fetch?: typeof fetch;
}

const API_BASE = "https://www.googleapis.com/youtube/v3/";
const YOUTUBE_HOSTS = new Set(["www.youtube.com", "youtube.com"]);
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const LATEST_LIMIT = 5;
/** Clips up to three minutes are Shorts and do not belong in the list. */
const SHORTS_LIMIT_SECONDS = 180;

interface ChannelListResponse {
  items?: {
    contentDetails?: {
      relatedPlaylists?: {
        uploads?: string;
      };
    };
  }[];
}

interface PlaylistItemsResponse {
  items?: {
    snippet?: {
      title?: string;
    };
    contentDetails?: {
      videoId?: string;
      videoPublishedAt?: string;
    };
    status?: {
      privacyStatus?: string;
    };
  }[];
}

interface VideoListResponse {
  items?: {
    id?: string;
    contentDetails?: {
      duration?: string;
    };
  }[];
}

function decodeHandle(segment: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return null;
  }
  if (decoded === "" || decoded.includes("/") || /\s/.test(decoded)) return null;
  return `@${decoded}`;
}

/** Turns a channel address into its handle or channel id, or null for any other link. */
export function channelRef(url: string): ChannelRef | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;
  if (!YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  const segments = parsed.pathname.split("/").filter((segment) => segment !== "");
  const first = segments[0];
  if (first === undefined) return null;

  if (first.startsWith("@")) {
    const rest = segments.slice(1);
    if (rest.length > 0 && !(rest.length === 1 && rest[0] === "videos")) return null;
    const handle = decodeHandle(first.slice(1));
    return handle === null ? null : { handle };
  }

  if (first === "channel") {
    const rest = segments.slice(1);
    if (rest.length !== 1 && !(rest.length === 2 && rest[1] === "videos")) return null;
    const id = rest[0];
    if (id === undefined || !CHANNEL_ID.test(id)) return null;
    return { channelId: id };
  }

  return null;
}

/** Parses the ISO 8601 duration the API returns, like PT1H2M3S or P1DT2H. */
function parseDuration(value: string | undefined): number | null {
  if (typeof value !== "string") return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value);
  if (match === null) return null;
  const [, days, hours, minutes, seconds] = match;
  if (days === undefined && hours === undefined && minutes === undefined && seconds === undefined) {
    return null;
  }
  const total =
    Number(days ?? 0) * 86_400 +
    Number(hours ?? 0) * 3_600 +
    Number(minutes ?? 0) * 60 +
    Number(seconds ?? 0);
  return Number.isFinite(total) ? total : null;
}

function apiUrl(endpoint: string, params: Record<string, string>, apiKey: string): string {
  const url = new URL(`${API_BASE}${endpoint}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  url.searchParams.set("key", apiKey);
  return url.href;
}

async function getJson<T>(fetcher: typeof fetch, url: string, endpoint: string): Promise<T> {
  const response = await fetcher(url);
  if (!response.ok) {
    throw new Error(`YouTube API ${endpoint}: статус ${response.status}`);
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new Error(`YouTube API ${endpoint}: некорректный ответ`);
  }
}

/** The five newest public videos of a channel, without Shorts and premieres still pending. */
export async function freshVideos(ref: ChannelRef, options: FreshVideosOptions): Promise<Video[]> {
  const fetcher = options.fetch ?? fetch;
  const channelParams: Record<string, string> = { part: "contentDetails" };
  if ("handle" in ref) channelParams.forHandle = ref.handle;
  else channelParams.id = ref.channelId;

  const channels = await getJson<ChannelListResponse>(
    fetcher,
    apiUrl("channels", channelParams, options.apiKey),
    "channels",
  );
  const uploads = channels.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (uploads === undefined || uploads === "") return [];

  const playlist = await getJson<PlaylistItemsResponse>(
    fetcher,
    apiUrl(
      "playlistItems",
      { part: "snippet,contentDetails,status", playlistId: uploads, maxResults: "25" },
      options.apiKey,
    ),
    "playlistItems",
  );
  const items = playlist.items ?? [];
  const publicIds: string[] = [];
  for (const item of items) {
    if (item.status?.privacyStatus !== "public") continue;
    const id = item.contentDetails?.videoId;
    if (typeof id === "string" && id !== "" && !publicIds.includes(id)) publicIds.push(id);
  }
  if (publicIds.length === 0) return [];

  const videos = await getJson<VideoListResponse>(
    fetcher,
    apiUrl("videos", { part: "contentDetails", id: publicIds.join(",") }, options.apiKey),
    "videos",
  );
  const durationById = new Map<string, number>();
  for (const item of videos.items ?? []) {
    if (typeof item.id !== "string") continue;
    const duration = parseDuration(item.contentDetails?.duration);
    if (duration !== null) durationById.set(item.id, duration);
  }

  const result: Video[] = [];
  for (const item of items) {
    if (item.status?.privacyStatus !== "public") continue;
    const id = item.contentDetails?.videoId;
    const title = item.snippet?.title;
    const publishedAt = item.contentDetails?.videoPublishedAt;
    if (typeof id !== "string" || id === "") continue;
    if (typeof title !== "string" || title === "") continue;
    if (typeof publishedAt !== "string" || Number.isNaN(Date.parse(publishedAt))) continue;
    const durationSeconds = durationById.get(id);
    if (durationSeconds === undefined || durationSeconds <= SHORTS_LIMIT_SECONDS) continue;
    result.push({
      id,
      title,
      url: `https://www.youtube.com/watch?v=${id}`,
      publishedAt,
      durationSeconds,
    });
  }

  result.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return result.slice(0, LATEST_LIMIT);
}
