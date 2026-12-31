/** The YouTube IFrame adapter: one player, its script and its clock. */

const API_URL = "https://www.youtube.com/iframe_api";
const FRAME_HOST = "https://www.youtube-nocookie.com";
// The cookieless host never sees the visitor's YouTube login, so a visitor who
// asked to sign in gets the player from youtube.com from then on.
const SIGNED_IN_HOST = "https://www.youtube.com";
const SIGN_IN_KEY = "nasluh-yt-signin";
export const SIGN_IN_URL =
  "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F";
const POLL_MS = 250;

interface YtPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  setPlaybackRate(rate: number): void;
  destroy(): void;
}

interface YtEvent {
  data?: number;
}

interface YtOptions {
  videoId: string;
  host: string;
  width: string;
  height: string;
  playerVars: Record<string, string | number | undefined>;
  events: {
    onReady: () => void;
    onStateChange: (event: YtEvent) => void;
    onError: (event: YtEvent) => void;
    onAutoplayBlocked: () => void;
  };
}

interface YtPlayerConstructor {
  new (target: HTMLElement, options: YtOptions): YtPlayer;
}

interface YtNamespace {
  Player: YtPlayerConstructor;
}

interface YtWindow {
  YT?: YtNamespace;
  onYouTubeIframeAPIReady?: () => void;
}

export interface VideoEvents {
  onPlaying(): void;
  onPaused(): void;
  onWaiting(): void;
  onEnded(): void;
  onFailed(): void;
  onProgress(position: number, elapsed: number): void;
  onDuration(duration: number): void;
}

export interface VideoStart {
  videoId: string;
  position: number;
  speed: number;
  events: VideoEvents;
}

interface Session {
  videoId: string;
  position: number;
  speed: number;
  events: VideoEvents;
  playing: boolean;
  paused: boolean;
  duration: number;
  ready: boolean;
  sought: boolean;
}

type ApiState = "none" | "loading" | "ready" | "failed";

let host: HTMLElement | null = null;
let session: Session | null = null;
let player: YtPlayer | null = null;
let child: HTMLElement | null = null;
let token = 0;
let polling: ReturnType<typeof setInterval> | undefined;
let reportedAt = 0;
let apiState: ApiState = "none";
let apiScript: HTMLScriptElement | null = null;
let trouble: string | null = null;

function ytWindow(): YtWindow | null {
  return typeof window === "undefined" ? null : (window as unknown as YtWindow);
}

function playerConstructor(): YtPlayerConstructor | null {
  const yt = ytWindow()?.YT;
  if (yt === undefined || yt === null) return null;
  return typeof yt.Player === "function" ? yt.Player : null;
}

function stopPolling(): void {
  if (polling === undefined) return;
  clearInterval(polling);
  polling = undefined;
}

let signInAsked = false;

export function allowSignIn(): void {
  signInAsked = true;
  try {
    localStorage.setItem(SIGN_IN_KEY, "1");
  } catch {
    // Storage is closed: the choice lasts until the page is left.
  }
}

function frameHost(): string {
  try {
    if (localStorage.getItem(SIGN_IN_KEY) === "1") return SIGNED_IN_HOST;
  } catch {
    // Storage is closed: only the choice made on this page counts.
  }
  return signInAsked ? SIGNED_IN_HOST : FRAME_HOST;
}

function deckOfHost(): HTMLElement | null {
  if (host === null || typeof host.closest !== "function") return null;
  return host.closest<HTMLElement>(".video-deck");
}

function showTrouble(reason: string): void {
  trouble = reason;
  const deck = deckOfHost();
  if (deck !== null) deck.dataset.videoError = reason;
}

function clearTrouble(): void {
  trouble = null;
  const deck = deckOfHost();
  if (deck !== null) delete deck.dataset.videoError;
}

function destroyPlayer(): void {
  token += 1;
  stopPolling();
  if (session !== null) {
    session.playing = false;
    session.ready = false;
    session.sought = false;
  }
  const current = player;
  player = null;
  if (current !== null) {
    try {
      current.destroy();
    } catch {
      // A player that never finished loading may have nothing to destroy.
    }
  }
  if (child !== null) {
    child.remove();
    child = null;
  }
}

function reportDuration(current: YtPlayer, currentSession: Session): void {
  let duration: number;
  try {
    duration = current.getDuration();
  } catch {
    return;
  }
  if (!Number.isFinite(duration) || duration <= 0) return;
  if (Math.abs(duration - currentSession.duration) <= 0.5) return;
  currentSession.duration = duration;
  currentSession.events.onDuration(duration);
}

function startPolling(myToken: number): void {
  stopPolling();
  polling = setInterval(() => {
    if (myToken !== token || session === null || player === null || !session.playing) return;
    const now = performance.now();
    const elapsed = Math.max(0, (now - reportedAt) / 1000);
    reportedAt = now;
    let position: number;
    try {
      position = player.getCurrentTime();
    } catch {
      return;
    }
    session.position = position;
    reportDuration(player, session);
    session.events.onProgress(position, elapsed);
  }, POLL_MS);
}

function ready(currentSession: Session, current: YtPlayer): void {
  currentSession.ready = true;
  current.setPlaybackRate(currentSession.speed);
  reportDuration(current, currentSession);
  if (currentSession.paused) return;
  current.seekTo(currentSession.position, true);
  currentSession.sought = true;
  current.playVideo();
}

function stateChanged(myToken: number, currentSession: Session, data: number | undefined): void {
  switch (data) {
    case 1:
      currentSession.paused = false;
      if (!currentSession.playing) {
        currentSession.playing = true;
        reportedAt = performance.now();
      }
      startPolling(myToken);
      currentSession.events.onPlaying();
      break;
    case 2:
      currentSession.playing = false;
      currentSession.paused = true;
      stopPolling();
      currentSession.events.onPaused();
      break;
    case 3:
      currentSession.playing = false;
      stopPolling();
      currentSession.events.onWaiting();
      break;
    case 0:
      currentSession.playing = false;
      currentSession.paused = true;
      stopPolling();
      currentSession.events.onEnded();
      break;
    default:
      break;
  }
}

function notifyFailure(reason: string): void {
  const currentSession = session;
  if (currentSession === null) return;
  showTrouble(reason);
  currentSession.playing = false;
  stopPolling();
  currentSession.events.onFailed();
}

function ensureApi(): void {
  if (playerConstructor() !== null) {
    apiState = "ready";
    return;
  }
  if (apiState === "loading") return;
  if (apiState === "ready") apiState = "none";

  const win = ytWindow();
  if (win === null) return;
  apiState = "loading";
  win.onYouTubeIframeAPIReady = () => {
    apiState = "ready";
    maybeCreatePlayer();
  };

  const script = document.createElement("script");
  script.src = API_URL;
  script.onerror = () => {
    if (apiScript !== script) return;
    apiState = "failed";
    apiScript = null;
    script.remove();
    notifyFailure("script");
  };
  apiScript = script;
  document.head.appendChild(script);
}

function maybeCreatePlayer(): void {
  const currentSession = session;
  if (currentSession === null || player !== null || host === null) return;
  const Ctor = playerConstructor();
  if (Ctor === null) return;

  // The API replaces this box with its iframe; React never sees either.
  const box = document.createElement("div");
  host.appendChild(box);
  child = box;
  token += 1;
  const myToken = token;

  let created: YtPlayer | null = null;
  const pending: (() => void)[] = [];
  const alive = () => myToken === token && session === currentSession;
  const call = (run: (current: YtPlayer) => void) => {
    if (!alive()) return;
    if (created === null) {
      pending.push(() => {
        if (alive() && created !== null) run(created);
      });
      return;
    }
    run(created);
  };

  try {
    created = new Ctor(box, {
      videoId: currentSession.videoId,
      host: frameHost(),
      width: "100%",
      height: "100%",
      playerVars: { playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: () => call((current) => ready(currentSession, current)),
        onStateChange: (event) => call(() => stateChanged(myToken, currentSession, event.data)),
        onError: (event) =>
          call(() => notifyFailure(event.data === undefined ? "unknown" : String(event.data))),
        onAutoplayBlocked: () =>
          call(() => {
            currentSession.playing = false;
            currentSession.paused = true;
            stopPolling();
            currentSession.events.onPaused();
          }),
      },
    });
  } catch {
    box.remove();
    child = null;
    notifyFailure("constructor");
    return;
  }
  player = created;
  for (const run of pending) run();
  pending.length = 0;
}

/** Registers the box the YouTube frame lives in; null when it leaves the page. */
export function setVideoHost(next: HTMLElement | null): void {
  if (host === next) return;
  destroyPlayer();
  host = next;
  if (host !== null && trouble !== null) showTrouble(trouble);
  if (host !== null && session !== null) {
    ensureApi();
    maybeCreatePlayer();
  }
}

/** Opens a new video, dropping the previous player. */
export function startVideo(start: VideoStart): void {
  stopVideo();
  clearTrouble();
  session = {
    videoId: start.videoId,
    position: start.position,
    speed: start.speed,
    events: start.events,
    playing: false,
    paused: false,
    duration: 0,
    ready: false,
    sought: false,
  };
  ensureApi();
  maybeCreatePlayer();
}

/** Stops the video and destroys its player; the loaded API stays for the next one. */
export function stopVideo(): void {
  destroyPlayer();
  session = null;
}

/** Drops a script that has not finished loading, so the next open loads it again. */
export function resetVideoApi(): void {
  if (apiState !== "loading") return;
  const script = apiScript;
  apiScript = null;
  apiState = "none";
  script?.remove();
}

export function playVideo(): boolean {
  if (session !== null) session.paused = false;
  if (player === null || session === null || !session.ready) return false;
  if (!session.sought) {
    player.seekTo(session.position, true);
    session.sought = true;
  }
  player.playVideo();
  return true;
}

export function pauseVideo(): void {
  if (session !== null) {
    session.playing = false;
    session.paused = true;
  }
  stopPolling();
  if (player === null || session === null || !session.ready) return;
  player.pauseVideo();
}

export function seekVideo(seconds: number): void {
  if (session === null) return;
  session.position = seconds;
  if (player === null || !session.ready || !session.sought) return;
  player.seekTo(seconds, true);
}

export function setVideoSpeed(rate: number): void {
  if (session === null) return;
  session.speed = rate;
  if (player === null || !session.ready) return;
  player.setPlaybackRate(rate);
}
