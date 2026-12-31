/** Finds the most recently saved chapter of a book in the player storage. */

import { type PlayerStorage, readPlayer } from "./store";

export interface ResumePoint {
  /** Index of the chapter in the book queue. */
  index: number;
  /** Saved place in seconds. */
  position: number;
  /** Time of the save, in milliseconds. */
  savedAt: number;
}

/**
 * The chapter with the latest saved position among the given track ids.
 * Null when none of them has a saved position.
 */
export function resumePoint(
  storage: PlayerStorage,
  trackIds: readonly number[],
): ResumePoint | null {
  const { positions } = readPlayer(storage);
  let best: ResumePoint | null = null;
  for (const [index, id] of trackIds.entries()) {
    const record = positions[String(id)];
    if (record === undefined || record.at <= 0) continue;
    if (best === null || record.savedAt > best.savedAt) {
      best = { index, position: record.at, savedAt: record.savedAt };
    }
  }
  return best;
}
