import type { Database } from "../db/client";

export interface YoutubeRecording {
  /** The id of the episode: the player saves positions under it. */
  id: number;
  videoId: string;
  watchUrl: string;
  narrator: string | null;
  durationSeconds: number | null;
}

/** The YouTube recording of a published book that has no LibriVox recording. */
export async function youtubeRecording(
  _db: Database,
  _slug: string,
): Promise<YoutubeRecording | null> {
  return null;
}
