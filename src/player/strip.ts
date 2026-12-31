/** The row of cassettes in the deck: one is in the bay, the next one lies on top. */

import type { Track } from "./state";

export interface Cassette {
  /** The place in the row. It never changes, the deck moves along the row instead. */
  at: number;
  track: Track;
}

export interface Strip {
  /** The place that has to be in the bay. */
  goal: number;
  tapes: Cassette[];
  queue: readonly Track[];
  index: number;
}

/** A few cassettes on both sides stay until quick presses have been played out. */
const BEHIND = 3;
const AHEAD = 2;

export function firstStrip(queue: readonly Track[], index: number): Strip {
  return arrange([], 0, queue, index);
}

/** One step along the row for any change, so a far episode does not run through the others. */
export function moveStrip(strip: Strip, queue: readonly Track[], index: number): Strip {
  const track = queue[index];
  if (track === undefined) return strip;
  const now = strip.tapes.find((tape) => tape.at === strip.goal);
  if (now?.track.id === track.id) return arrange(strip.tapes, strip.goal, queue, index);
  const back = queue === strip.queue && index === strip.index - 1;
  return arrange(strip.tapes, strip.goal + (back ? -1 : 1), queue, index);
}

function arrange(
  old: readonly Cassette[],
  goal: number,
  queue: readonly Track[],
  index: number,
): Strip {
  const tapes = old.filter(
    ({ at }) => at >= goal - BEHIND && at <= goal + AHEAD && at !== goal && at !== goal + 1,
  );
  const track = queue[index];
  const next = queue[index + 1];
  if (track !== undefined) tapes.push({ at: goal, track });
  if (next !== undefined) tapes.push({ at: goal + 1, track: next });
  tapes.sort((a, b) => a.at - b.at);
  return { goal, tapes, queue, index };
}
