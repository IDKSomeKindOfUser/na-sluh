import "server-only";
import { unstable_cache } from "next/cache";
import { type ChannelRef, channelRef, freshVideos, type Video } from "./channel";

/** How long a fetched list stays fresh before the API is asked again. */
const REVALIDATE_SECONDS = 6 * 60 * 60;
/** YouTube API terms allow keeping its data for no longer than 30 days. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** A hanging API call must not hold the page for long. */
const FETCH_TIMEOUT_MS = 10_000;

interface CachedVideos {
  fetchedAt: number;
  videos: Video[];
}

const cachedChannelVideos = unstable_cache(
  async (ref: ChannelRef): Promise<CachedVideos> => {
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (apiKey === undefined || apiKey === "") {
      throw new Error("Ключ YouTube API не задан");
    }
    const videos = await freshVideos(ref, {
      apiKey,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }),
    });
    return { fetchedAt: Date.now(), videos };
  },
  ["youtube-channel-videos"],
  { revalidate: REVALIDATE_SECONDS },
);

function failureMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "таймаут запроса";
    // Fresh video errors name only the API endpoint and its status, never the key or the URL.
    if (error.message.startsWith("YouTube API")) return error.message;
  }
  return "сеть недоступна или сервис не ответил";
}

/** Newest videos of the channel behind a catalogue link; empty when unavailable. */
export async function loadChannelVideos(url: string): Promise<Video[]> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (apiKey === undefined || apiKey === "") return [];
  const ref = channelRef(url);
  if (ref === null) return [];

  let cached: CachedVideos;
  try {
    cached = await cachedChannelVideos(ref);
  } catch (error) {
    console.warn(`Не удалось загрузить свежие видео YouTube: ${failureMessage(error)}`);
    return [];
  }
  if (
    typeof cached?.fetchedAt !== "number" ||
    !Array.isArray(cached.videos) ||
    Date.now() - cached.fetchedAt > MAX_AGE_MS
  ) {
    return [];
  }
  return cached.videos;
}
