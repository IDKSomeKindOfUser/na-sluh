/** The one player of the site: it keeps the state, the audio and the lock screen in step. */

import {
  currentTrack,
  initialState,
  type PlayerEvent,
  type PlayerState,
  reduce,
  type SleepOption,
  type Track,
} from "./state";
import { browserStorage, readPlayer, savedPosition, savePosition, saveSpeed } from "./store";
import {
  pauseVideo,
  playVideo,
  resetVideoApi,
  seekVideo,
  setVideoHost,
  setVideoSpeed,
  startVideo,
  stopVideo,
} from "./video";

/** A source that is silent for this long counts as one that does not answer. */
const PATIENCE_MS = 20_000;
const SAVE_EVERY_MS = 5_000;
const RESUME_GRACE_MS = 1_500;

let state: PlayerState = initialState;
let audio: HTMLAudioElement | null = null;
/** The address the audio has now. The element itself reports a resolved one. */
let loaded: string | null = null;
let reportedAt = 0;
let savedAt = 0;
let lastSaved: { id: number; position: number } | null = null;
let patience: ReturnType<typeof setTimeout> | undefined;
let resumeGrace: ReturnType<typeof setTimeout> | undefined;
let pageHideBound = false;
/** Whether the current track has played since it was opened. */
let started = false;
const listeners = new Set<() => void>();

function dispatch(event: PlayerEvent): void {
  const next = reduce(state, event);
  if (next === state) return;
  const before = state;
  state = next;
  follow(before);
  for (const listener of listeners) listener();
}

function remember(from: PlayerState): void {
  const track = currentTrack(from);
  if (track === null) return;
  // A track opened at the start but not yet played keeps its old bookmark.
  if (!started && from.status !== "ended" && from.position === 0) return;
  // A finished episode starts from the beginning next time.
  const position = from.status === "ended" ? 0 : from.position;
  // An idle tab must not overwrite a newer bookmark of another tab.
  if (
    from.status !== "ended" &&
    lastSaved !== null &&
    lastSaved.id === track.id &&
    lastSaved.position === position
  ) {
    return;
  }
  savedAt = performance.now();
  lastSaved = { id: track.id, position };
  savePosition(browserStorage, track.id, position, from.duration, Date.now());
}

/** Does with the audio what the new state asks for. */
function follow(before: PlayerState): void {
  const track = currentTrack(state);
  const changed = track?.id !== currentTrack(before)?.id;
  if (changed) clearResumeGrace();
  if (changed) remember(before);
  if (changed) started = false;
  if (state.status === "playing") started = true;
  if (state.status !== "loading") clearTimeout(patience);

  if ("mediaSession" in navigator) {
    const { status } = state;
    navigator.mediaSession.playbackState =
      status === "off" ? "none" : status === "playing" ? "playing" : "paused";
  }
  if (track === null) {
    release();
    stopVideo();
    return;
  }
  const previous = currentTrack(before);
  const opened = state.status === "loading" && (changed || before.status === "failed");

  if (track.videoId !== undefined) {
    if (audio !== null && (changed || loaded !== null)) release();
    if (opened) {
      wait();
      openVideo(track, state.position, state.speed);
    } else if (state.status === "loading" && before.status !== "loading") wait();
    if (state.status === "failed") {
      stopVideo();
      if (before.status !== "failed") resetVideoApi();
    }
    if (state.status === "paused" && before.status !== "paused") pauseVideo();
    if (state.status === "paused" && before.status === "playing") remember(state);
    if (state.status === "ended" && before.status !== "ended") remember(state);
    if (state.speed !== before.speed) setVideoSpeed(state.speed);
    return;
  }

  if (previous?.videoId !== undefined) stopVideo();
  if (opened) load(track, state.position);
  else if (state.status === "loading" && before.status !== "loading") wait();

  if (state.status === "paused" && before.status === "playing") {
    audio?.pause();
    remember(state);
  }
  if (state.status === "ended" && before.status !== "ended") remember(state);
  if (changed) describe(track);
  if (state.speed !== before.speed && audio !== null) audio.playbackRate = state.speed;
}

function bindPageHide(): void {
  if (pageHideBound) return;
  pageHideBound = true;
  window.addEventListener("pagehide", () => remember(state));
}

function openVideo(track: Track, position: number, speed: number): void {
  const videoId = track.videoId;
  if (videoId === undefined) return;
  bindPageHide();
  startVideo({
    videoId,
    position,
    speed,
    events: {
      onPlaying: () => {
        clearResumeGrace();
        dispatch({ type: "playing" });
      },
      onPaused: () => {
        clearResumeGrace();
        dispatch({ type: "paused" });
      },
      onWaiting: () => dispatch({ type: "waiting" }),
      onEnded: () => {
        clearResumeGrace();
        dispatch({ type: "ended" });
      },
      onFailed: () => {
        clearResumeGrace();
        if (state.status === "off") return;
        remember(state);
        dispatch({ type: "failed" });
      },
      onProgress: (current, elapsed) => {
        if (state.status === "off") return;
        dispatch({ type: "progress", position: current, elapsed });
        if (performance.now() - savedAt > SAVE_EVERY_MS && state.status === "playing") {
          remember(state);
        }
      },
      onDuration: (duration) => dispatch({ type: "duration", duration }),
    },
  });
}

function wait(): void {
  clearTimeout(patience);
  patience = setTimeout(fail, PATIENCE_MS);
}

function clearResumeGrace(): void {
  clearTimeout(resumeGrace);
  resumeGrace = undefined;
}

function fail(): void {
  if (state.status === "off") return;
  remember(state);
  loaded = null;
  dispatch({ type: "failed" });
  audio?.pause();
}

function release(): void {
  if (audio === null) return;
  loaded = null;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
}

/** Must run inside the click: browsers start sound only then. */
function load(track: Track, position: number): void {
  const element = sound();
  loaded = track.audioUrl;
  element.src = track.audioUrl;
  // Before the file is known this is where playback starts.
  element.currentTime = position;
  element.defaultPlaybackRate = state.speed;
  element.playbackRate = state.speed;
  start();
  wait();
}

function start(): void {
  if (audio === null) return;
  audio.play().catch((error: unknown) => {
    // AbortError: another episode or a pause came first. The audio itself reports a bad source.
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      dispatch({ type: "paused" });
    }
  });
}

function sound(): HTMLAudioElement {
  if (audio !== null) return audio;
  const element = new Audio();
  element.preload = "auto";
  audio = element;
  const on = (type: keyof HTMLMediaElementEventMap, run: () => void) =>
    element.addEventListener(type, () => {
      if (loaded !== null) run();
    });
  // The button answers at once, even when the sound still has to come.
  on("play", () => {
    if (state.status !== "paused" && state.status !== "ended") return;
    reportedAt = performance.now();
    dispatch({ type: "playing" });
    if (element.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) dispatch({ type: "waiting" });
  });
  on("playing", () => {
    reportedAt = performance.now();
    dispatch({ type: "playing" });
  });
  on("waiting", () => dispatch({ type: "waiting" }));
  on("pause", () => {
    // A late report from before the next start says nothing about now.
    if (element.paused && !element.ended) dispatch({ type: "paused" });
  });
  // Safari may forget the place it was given before it knew the file.
  on("loadedmetadata", () => {
    if (Math.abs(element.currentTime - state.position) > 1) element.currentTime = state.position;
  });
  on("durationchange", () => dispatch({ type: "duration", duration: element.duration }));
  on("timeupdate", () => {
    if (element.seeking || element.readyState === 0) return;
    const now = performance.now();
    const elapsed = (now - reportedAt) / 1000;
    reportedAt = now;
    dispatch({ type: "progress", position: element.currentTime, elapsed });
    if (now - savedAt > SAVE_EVERY_MS && state.status === "playing") remember(state);
  });
  on("ended", () => dispatch({ type: "ended" }));
  on("error", () => {
    if (element.error !== null) fail();
  });
  window.addEventListener("pagehide", () => remember(state));
  handleKeys();
  return element;
}

/** The lock screen and the buttons of headphones. */
function handleKeys(): void {
  if (!("mediaSession" in navigator)) return;
  const actions: [MediaSessionAction, (details: MediaSessionActionDetails) => void][] = [
    ["play", () => resume()],
    ["pause", () => pause()],
    ["seekbackward", (details) => skip(-(details.seekOffset ?? 15))],
    ["seekforward", (details) => skip(details.seekOffset ?? 30)],
    ["seekto", (details) => details.seekTime !== undefined && seek(details.seekTime)],
    ["previoustrack", () => previous()],
    ["nexttrack", () => next()],
  ];
  for (const [action, run] of actions) {
    try {
      navigator.mediaSession.setActionHandler(action, run);
    } catch {
      // An older browser does not know this button.
    }
  }
}

function describe(track: Track): void {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  const artwork = track.cover === undefined ? [] : [{ src: track.cover }];
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.show,
    artwork,
  });
}

/** Where the video player wants the YouTube frame; null when it leaves the page. */
export function attachVideo(host: HTMLElement | null): void {
  setVideoHost(host);
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getState(): PlayerState {
  return state;
}

export function getServerState(): PlayerState {
  return initialState;
}

/** Plays an episode of the list, or pauses and resumes it when it is already in the player. */
export function toggleTrack(queue: Track[], index: number): void {
  const track = queue[index];
  if (track === undefined) return;
  if (state.status !== "off" && currentTrack(state)?.id === track.id) {
    toggle();
    return;
  }
  if (state.status === "off") {
    const { speed } = readPlayer(browserStorage);
    dispatch({ type: "speed", speed });
  }
  dispatch({ type: "open", queue, index, position: savedPosition(browserStorage, track.id) });
}

export function toggle(): void {
  if (state.status === "playing" || state.status === "loading") pause();
  else resume();
}

export function pause(): void {
  clearResumeGrace();
  if (state.status !== "playing" && state.status !== "loading") return;
  dispatch({ type: "paused" });
  audio?.pause();
}

export function resume(): void {
  if (state.status === "failed") {
    retry();
    return;
  }
  const track = currentTrack(state);
  if (track?.videoId !== undefined) {
    if (state.status !== "paused" && state.status !== "ended") return;
    // Awake from the press on: the bookmark going down must not show the start we rewind to.
    if (state.asleep) dispatch({ type: "sleep", option: "off" });
    if (state.status === "ended") seek(0);
    // At the very end, where the sleep timer stopped it, there is nothing left to play.
    else if (state.duration !== null && state.position >= state.duration - 0.5) seek(0);
    if (!playVideo()) {
      // The player is still on its way: show loading and give it the usual patience.
      dispatch({ type: "playing" });
      dispatch({ type: "waiting" });
    } else {
      // A ready player may still stay silent: show loading after a short grace.
      clearResumeGrace();
      resumeGrace = setTimeout(() => {
        resumeGrace = undefined;
        if (state.status !== "paused" && state.status !== "ended") return;
        dispatch({ type: "playing" });
        dispatch({ type: "waiting" });
      }, RESUME_GRACE_MS);
    }
    return;
  }
  if (audio === null || (state.status !== "paused" && state.status !== "ended")) return;
  // Awake from the press on: the bookmark going down must not show the start we rewind to.
  if (state.asleep) dispatch({ type: "sleep", option: "off" });
  if (state.status === "ended") seek(0);
  // At the very end, where the sleep timer stopped it, there is nothing left to play.
  else if (state.duration !== null && state.position >= state.duration - 0.5) seek(0);
  start();
}

export function retry(): void {
  dispatch({ type: "retry" });
}

export function seek(position: number): void {
  dispatch({ type: "seek", position });
  if (currentTrack(state)?.videoId !== undefined) seekVideo(state.position);
  else if (audio !== null && loaded !== null) audio.currentTime = state.position;
}

export function skip(by: number): void {
  seek(state.position + by);
}

export function next(): void {
  dispatch({ type: "next" });
}

function previous(): void {
  const index = state.index;
  dispatch({ type: "previous" });
  if (state.index !== index) return;
  if (currentTrack(state)?.videoId !== undefined) seekVideo(0);
  else if (audio !== null && loaded !== null) audio.currentTime = 0;
}

export function setSpeed(speed: number): void {
  dispatch({ type: "speed", speed });
  saveSpeed(browserStorage, state.speed);
}

export function setSleep(option: SleepOption): void {
  dispatch({ type: "sleep", option });
}

export function close(): void {
  clearResumeGrace();
  remember(state);
  dispatch({ type: "close" });
}
