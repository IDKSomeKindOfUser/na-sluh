/** The pure state of the podcast player: no React and no DOM. */

export interface Track {
  id: number;
  slug: string;
  show: string;
  title: string;
  audioUrl: string;
  pageUrl: string;
  durationSeconds: number | null;
  /** The picture and the colour of the show, for the player and the lock screen. */
  cover?: string;
  color?: string;
  /** A recording saved by the removed YouTube player. It is ignored, never played as audio. */
  videoId?: string;
}

export type Status = "off" | "loading" | "playing" | "paused" | "failed" | "ended";

export type SleepOption = "off" | 15 | 30 | 45 | "end";

export interface PlayerState {
  status: Status;
  queue: Track[];
  index: number;
  position: number;
  duration: number | null;
  speed: number;
  sleep: SleepOption;
  sleepLeft: number | null;
  asleep: boolean;
}

export const SPEEDS: number[] = [0.75, 1, 1.25, 1.5, 1.75, 2];

export const initialState: PlayerState = {
  status: "off",
  queue: [],
  index: 0,
  position: 0,
  duration: null,
  speed: 1,
  sleep: "off",
  sleepLeft: null,
  asleep: false,
};

export type PlayerEvent =
  | { type: "open"; queue: Track[]; index: number; position: number }
  | { type: "playing" }
  | { type: "waiting" }
  | { type: "paused" }
  | { type: "progress"; position: number; elapsed: number }
  | { type: "duration"; duration: number }
  | { type: "seek"; position: number }
  | { type: "skip"; by: number }
  | { type: "speed"; speed: number }
  | { type: "sleep"; option: SleepOption }
  | { type: "failed" }
  | { type: "retry" }
  | { type: "ended" }
  | { type: "next" }
  | { type: "previous" }
  | { type: "close" };

const SLEEP_MINUTES = new Set<number>([15, 30, 45]);
/** Position up to this many seconds is treated as the start of the track by "previous". */
const RESTART_THRESHOLD = 3;

function isSleepOption(value: unknown): value is SleepOption {
  return (
    value === "off" || value === "end" || (typeof value === "number" && SLEEP_MINUTES.has(value))
  );
}

function clampPosition(position: number, duration: number | null): number {
  const atLeastZero = Math.max(0, position);
  return duration === null ? atLeastZero : Math.min(duration, atLeastZero);
}

function isAudioTrack(track: Track | undefined): track is Track {
  return track !== undefined && track.videoId === undefined;
}

/** Switches to queue[index] from the start, keeping speed and a running sleep timer. */
function openAt(state: PlayerState, queue: Track[], index: number, position: number): PlayerState {
  let found = -1;
  let track: Track | undefined;
  for (let at = index; at < queue.length; at += 1) {
    const candidate = queue[at];
    if (isAudioTrack(candidate)) {
      found = at;
      track = candidate;
      break;
    }
  }
  if (track === undefined || found < 0) return state;
  const audio = queue.some((item) => !isAudioTrack(item))
    ? queue.filter((item) => isAudioTrack(item))
    : queue;
  const audioIndex = queue.slice(0, found).filter((item) => isAudioTrack(item)).length;
  return {
    ...state,
    status: "loading",
    queue: audio,
    index: audioIndex,
    position,
    duration: track.durationSeconds,
    asleep: false,
  };
}

function applyProgress(state: PlayerState, position: number, elapsed: number): PlayerState {
  if (state.status === "off") return state;

  const nextPosition = Number.isFinite(position) ? position : state.position;
  const playing = state.status === "playing";
  const counted = playing && Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;

  if (playing && typeof state.sleep === "number" && state.sleepLeft !== null) {
    const left = state.sleepLeft - counted;
    if (left <= 0) {
      return {
        ...state,
        position: nextPosition,
        status: "paused",
        asleep: true,
        sleep: "off",
        sleepLeft: null,
      };
    }
    return { ...state, position: nextPosition, sleepLeft: left };
  }

  return { ...state, position: nextPosition };
}

function applySeek(state: PlayerState, position: number): PlayerState {
  if (state.status === "off" || !Number.isFinite(position)) return state;
  const nextPosition = clampPosition(position, state.duration);
  const status = state.status === "ended" ? "paused" : state.status;
  return { ...state, position: nextPosition, status };
}

function applySkip(state: PlayerState, by: number): PlayerState {
  if (state.status === "off" || !Number.isFinite(by)) return state;
  return applySeek(state, state.position + by);
}

function applySleep(state: PlayerState, option: SleepOption): PlayerState {
  if (!isSleepOption(option)) return state;
  if (state.status === "off") return state;
  const sleepLeft = typeof option === "number" ? option * 60 : null;
  return { ...state, sleep: option, sleepLeft, asleep: false };
}

function applyEnded(state: PlayerState): PlayerState {
  // While paused an `ended` is not the end of listening: Firefox sends it for a seek to the very
  // end, and the sleep timer may have stopped the episode on its last second.
  if (state.status === "off" || state.status === "paused") return state;

  if (state.sleep === "end") {
    return {
      ...state,
      status: "paused",
      asleep: true,
      sleep: "off",
      sleepLeft: null,
      position: state.duration ?? state.position,
    };
  }

  if (state.index + 1 < state.queue.length) {
    return openAt(state, state.queue, state.index + 1, 0);
  }

  return { ...state, status: "ended" };
}

function applyNext(state: PlayerState): PlayerState {
  if (state.status === "off") return state;
  if (state.index + 1 >= state.queue.length) return state;
  return openAt(state, state.queue, state.index + 1, 0);
}

function applyPrevious(state: PlayerState): PlayerState {
  if (state.status === "off") return state;
  if (state.position > RESTART_THRESHOLD) return { ...state, position: 0 };
  if (state.index > 0) return openAt(state, state.queue, state.index - 1, 0);
  return { ...state, position: 0 };
}

function applyEvent(state: PlayerState, event: PlayerEvent): PlayerState {
  switch (event.type) {
    case "open": {
      if (
        event.queue.length === 0 ||
        !Number.isInteger(event.index) ||
        event.index < 0 ||
        event.index >= event.queue.length
      ) {
        return state;
      }
      if (!isAudioTrack(event.queue[event.index])) return state;
      return openAt(state, event.queue, event.index, event.position);
    }
    case "playing": {
      if (state.status === "off") return state;
      if (state.status === "playing" && !state.asleep) return state;
      return { ...state, status: "playing", asleep: false };
    }
    case "waiting": {
      if (state.status !== "playing") return state;
      return { ...state, status: "loading" };
    }
    case "paused": {
      if (state.status !== "loading" && state.status !== "playing") return state;
      return { ...state, status: "paused" };
    }
    case "progress":
      return applyProgress(state, event.position, event.elapsed);
    case "duration": {
      if (!Number.isFinite(event.duration) || event.duration <= 0) return state;
      return { ...state, duration: event.duration };
    }
    case "seek":
      return applySeek(state, event.position);
    case "skip":
      return applySkip(state, event.by);
    case "speed": {
      if (!SPEEDS.includes(event.speed)) return state;
      if (event.speed === state.speed) return state;
      return { ...state, speed: event.speed };
    }
    case "sleep":
      return applySleep(state, event.option);
    case "failed": {
      if (state.status === "off") return state;
      return { ...state, status: "failed" };
    }
    case "retry": {
      if (state.status !== "failed") return state;
      return { ...state, status: "loading" };
    }
    case "ended":
      return applyEnded(state);
    case "next":
      return applyNext(state);
    case "previous":
      return applyPrevious(state);
    case "close":
      return { ...initialState, speed: state.speed };
  }
}

function withoutLegacyVideo(state: PlayerState): PlayerState {
  if (!state.queue.some((track) => !isAudioTrack(track))) return state;
  const current = state.queue[state.index];
  if (!isAudioTrack(current)) return { ...initialState, speed: state.speed };
  const queue = state.queue.filter((track) => isAudioTrack(track));
  const index = state.queue.slice(0, state.index).filter((track) => isAudioTrack(track)).length;
  return { ...state, queue, index };
}

export function reduce(state: PlayerState, event: PlayerEvent): PlayerState {
  return applyEvent(withoutLegacyVideo(state), event);
}

export function currentTrack(state: PlayerState): Track | null {
  const track = state.queue[state.index];
  return isAudioTrack(track) ? track : null;
}
