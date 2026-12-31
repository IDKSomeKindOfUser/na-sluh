"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import { useLang, useTexts } from "@/i18n/client";
import { localPath } from "@/i18n/lang";
import { keepScreenStill } from "@/motion/still";
import {
  attachVideo,
  close,
  pause,
  retry,
  seek,
  setSleep,
  setSpeed,
  skip,
  toggle,
} from "@/player/player";
import {
  currentTrack,
  type Status as PlayerStatus,
  type SleepOption,
  SPEEDS,
} from "@/player/state";
import { formatClock } from "@/player/time";
import { usePlayer, useShown } from "@/player/use-player";
import { allowSignIn, SIGN_IN_URL } from "@/player/video";
import { OutIcon } from "./icons";

const sleepOption = (value: string): SleepOption =>
  value === "15" || value === "30" || value === "45"
    ? (Number(value) as 15 | 30 | 45)
    : value === "end"
      ? "end"
      : "off";

const SHEET_QUERY = "(max-width: 960px) and (min-height: 500px)";

/** The video player takes the screen only while the current track is a YouTube recording. */
export default function VideoDeck() {
  const on = usePlayer(
    (state) => state.status !== "off" && currentTrack(state)?.videoId !== undefined,
  );
  return on ? <OpenVideoDeck /> : null;
}

function OpenVideoDeck() {
  const lang = useLang();
  const t = useTexts();
  const speedOptions = SPEEDS.map((speed) => ({
    value: String(speed),
    label: t.format.speed(speed),
  }));
  const sleepOptions = [
    { value: "off", label: t.player.sleepOff },
    { value: "15", label: t.sleep.min15 },
    { value: "30", label: t.sleep.min30 },
    { value: "45", label: t.sleep.min45 },
    { value: "end", label: t.player.sleepEndRecording },
  ];
  const root = useRef<HTMLElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const playRef = useRef<HTMLButtonElement>(null);
  const pendingRetryFocus = useRef(false);
  const focusBefore = useRef(false);
  const previousStatus = useRef<PlayerStatus | null>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const foldRef = useRef<HTMLButtonElement>(null);
  const expandedBefore = useRef(false);
  const restoreFocus = useRef(false);
  const pathname = usePathname();

  const status = useShown((state) => state.status);
  focusBefore.current =
    typeof document !== "undefined" &&
    root.current !== null &&
    document.activeElement !== null &&
    root.current.contains(document.activeElement);
  const track = useShown((state) => currentTrack(state));
  const position = useShown((state) => state.position);
  const duration = useShown((state) => state.duration);
  const speed = useShown((state) => state.speed);
  const sleep = useShown((state) => state.sleep);
  const sleepLeft = useShown((state) => state.sleepLeft);

  const [expanded, setExpanded] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [concealed, setConcealed] = useState(false);

  // The page gives room to the column and gets the dock's padding back when the player leaves.
  useLayoutEffect(() => {
    document.documentElement.dataset.video = "";
    return () => {
      keepScreenStill();
      delete document.documentElement.dataset.video;
    };
  }, []);

  // The engine draws the YouTube frame itself in this box; React never puts children in it.
  useLayoutEffect(() => {
    attachVideo(screen.current);
    return () => attachVideo(null);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(SHEET_QUERY);
    const update = () => setSheet(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  // While the sheet covers the screen the page behind it is out of reach.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page gets inert after navigation
  useEffect(() => {
    if (!sheet || !expanded) return;
    const pages = [...document.querySelectorAll<HTMLElement>(".page, .skip")];
    const before = pages.map((page) => page.inert);
    for (const page of pages) page.inert = true;
    return () => {
      pages.forEach((page, index) => {
        if (page.isConnected) page.inert = before[index] ?? false;
      });
    };
  }, [sheet, expanded, pathname]);

  useEffect(() => {
    const before = previousStatus.current ?? status;
    previousStatus.current = status;
    const active = document.activeElement;
    const inside = root.current !== null && active !== null && root.current.contains(active);
    if (status === "failed") {
      if (before !== "failed" && (focusBefore.current || pendingRetryFocus.current)) {
        retryRef.current?.focus({ preventScroll: true });
      }
      pendingRetryFocus.current = false;
      return;
    }
    if (
      pendingRetryFocus.current &&
      before !== status &&
      (status === "playing" || status === "paused")
    ) {
      pendingRetryFocus.current = false;
      if (
        active === null ||
        active === document.body ||
        active === document.documentElement ||
        inside
      ) {
        playRef.current?.focus({ preventScroll: true });
      }
    }
  }, [status]);

  useEffect(() => {
    const was = expandedBefore.current;
    expandedBefore.current = expanded;
    if (!sheet) return;
    if (expanded && !was) {
      foldRef.current?.focus({ preventScroll: true });
    } else if (!expanded && was && restoreFocus.current) {
      restoreFocus.current = false;
      expandRef.current?.focus({ preventScroll: true });
    }
  }, [expanded, sheet]);

  useEffect(() => {
    if (!sheet || !expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target;
      if (target instanceof HTMLElement && target.tagName === "SELECT") return;
      restoreFocus.current = true;
      setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet, expanded]);

  useEffect(() => {
    if (status === "playing" || status === "loading") setConcealed(false);
  }, [status]);

  // A hidden tab or a frame that left the viewport stops the video and never starts it again.
  // While the player loads only the tab counts: on a low screen the frame starts below the fold.
  useEffect(() => {
    if (status !== "playing" && status !== "loading") return;
    const box = screen.current;
    if (box === null) return;
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      setConcealed(true);
      pause();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
    };
    if (document.visibilityState === "hidden") {
      stop();
      return;
    }
    let observer: IntersectionObserver | null = null;
    if (status === "playing" && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting || entry.intersectionRatio < 0.99) {
              stop();
              break;
            }
          }
        },
        { threshold: [0, 0.99, 1] },
      );
      observer.observe(box);
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [status]);

  if (track === null) return null;

  const failed = status === "failed";
  const running = status === "playing" || status === "loading";
  const playing = status === "playing";
  const playName = running ? t.player.pause : t.player.play;
  const dataState = failed ? "unavailable" : playing ? "playing" : "paused";
  const color = track.color ?? DEFAULT_COLOR;
  const cover = track.cover ?? null;
  const watchUrl = track.pageUrl;
  const length = duration === null ? 0 : Math.max(0, Math.floor(duration));
  const shown = Math.min(Math.floor(position), length > 0 ? length : Number.POSITIVE_INFINITY);
  const share = length > 0 ? Math.min(1, Math.max(0, shown / length)) : 0;
  const warningHidden = concealed && !running;
  const sleepMinutes = sleepLeft === null ? null : Math.max(1, Math.ceil(sleepLeft / 60));
  const sleepLabel =
    sleepMinutes !== null
      ? t.player.minutesShort(sleepMinutes)
      : sleep !== "off"
        ? t.player.untilEnd
        : t.player.timer;
  const compact = sheet && !expanded;
  const headInert = sheet && !expanded;
  const progressStyle = { "--progress": `${share * 100}%` } as CSSProperties;
  const fractionStyle = { "--fraction": share } as CSSProperties;

  const expand = () => {
    restoreFocus.current = false;
    setExpanded(true);
  };

  const collapse = () => {
    restoreFocus.current = true;
    setExpanded(false);
  };

  const leave = () => {
    if (root.current?.contains(document.activeElement)) {
      for (const page of document.querySelectorAll<HTMLElement>(".page")) page.inert = false;
      document.querySelector<HTMLElement>("#main")?.focus({ preventScroll: true });
    }
    close();
  };

  return (
    <section
      ref={root}
      className={expanded ? "video-deck expanded" : "video-deck"}
      aria-label={t.video.region}
      data-state={dataState}
      style={{ "--bg": color, "--ink": inkFor(color) } as CSSProperties}
    >
      <div className="video-sheet-head" inert={headInert}>
        <strong className="video-now">{t.video.nowPlaying}</strong>
        <div className="video-sheet-actions">
          <button type="button" className="video-close" aria-label={t.player.close} onClick={leave}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 5l14 14M5 19 19 5" strokeWidth="2.4" />
            </svg>
          </button>
          <button
            type="button"
            className="video-fold"
            ref={foldRef}
            aria-label={t.video.collapse}
            aria-expanded={expanded}
            aria-controls="video-full"
            onClick={collapse}
          >
            {t.video.collapse}
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m5 15 7-7 7 7" />
            </svg>
          </button>
        </div>
      </div>
      <div className="video-top" inert={compact}>
        <div className="video-identity">
          <div className="video-art" aria-hidden="true">
            <span className="video-disc" />
            <span className="video-cover">
              {cover === null ? (
                <svg className="video-cover-drawn" viewBox="0 0 200 200" aria-hidden="true">
                  <rect width="200" height="200" fill="var(--bg)" />
                  <g fill="var(--ink)" transform="translate(100 76) scale(.8)">
                    <path d="M-80-48Q-30-65-4-28V62Q-35 33-80 49ZM80-48Q30-65 4-28V62Q35 33 80 49Z" />
                  </g>
                  <path d="M0 158H200V200H0Z" fill="var(--ink)" />
                </svg>
              ) : (
                // biome-ignore lint/performance/noImgElement: the static cover of the book
                <img src={cover} alt="" />
              )}
            </span>
          </div>
          <div className="video-caption">
            <h2 lang="ru">{track.title}</h2>
            <p lang="ru">{track.show}</p>
            <div className="video-channel">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="2" y="5" width="20" height="14" rx="4" />
                <path d="M10 9v6l5-3z" fill="currentColor" stroke="none" />
              </svg>
              {t.video.channel}
            </div>
          </div>
        </div>
      </div>
      <div className="video-screen" ref={screen} />
      <div className="video-full" id="video-full" inert={compact}>
        <div className="video-full-inner">
          <div className="video-window">
            <div className="video-tape" aria-hidden="true">
              <Reel />
              <i />
              <span className="video-status">
                {failed ? "" : running ? t.player.playing : t.player.pause}
              </span>
              <i />
              <Reel />
            </div>
            <div className="video-clock" hidden={failed}>
              <span>{formatClock(shown)}</span>
              <input
                type="range"
                min={0}
                max={Math.max(1, length)}
                step={1}
                value={Math.min(shown, Math.max(1, length))}
                disabled={length === 0}
                aria-label={t.video.positionRecording}
                aria-valuetext={t.player.positionOf(formatClock(shown), formatClock(length))}
                style={progressStyle}
                onChange={(event) => seek(Number(event.target.value))}
              />
              <span>{formatClock(length)}</span>
            </div>
            <div className="video-trouble" hidden={!failed}>
              <span>{t.video.unavailable}</span>
              <a href={SIGN_IN_URL} target="_blank" rel="noopener noreferrer" onClick={allowSignIn}>
                {t.video.signIn}
              </a>
              <button
                ref={retryRef}
                type="button"
                className="video-retry"
                onClick={() => {
                  pendingRetryFocus.current = true;
                  retry();
                }}
              >
                {t.video.retry}
              </button>
              <a href={watchUrl} target="_blank" rel="noopener noreferrer">
                {t.video.onYouTube}
                <OutIcon />
              </a>
            </div>
          </div>
          <div className="video-pad">
            <button
              type="button"
              className="video-key video-jump"
              aria-label={t.video.back15}
              disabled={failed}
              onClick={() => skip(-15)}
            >
              <span className="video-cap">
                <svg viewBox="0 0 36 36" aria-hidden="true">
                  <path d="M7 11A13 13 0 1 1 5 20M7 4v7h7" />
                  <text x="18" y="23.5" textAnchor="middle">
                    15
                  </text>
                </svg>
                <span className="video-label">{t.player.back}</span>
              </span>
            </button>
            <button
              ref={playRef}
              type="button"
              className="video-key video-play"
              aria-label={playName}
              data-on={running ? "" : undefined}
              disabled={failed}
              onClick={toggle}
            >
              <span className="video-cap">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d={
                      running
                        ? "M5 3h5v18H5zM14 3h5v18h-5z"
                        : "M5 3.8Q5 1 7.5 2.5L21 10.6Q23.5 12 21 13.5L7.5 21.5Q5 23 5 20Z"
                    }
                  />
                </svg>
                <span className="video-label">{playName}</span>
              </span>
            </button>
            <button
              type="button"
              className="video-key video-jump"
              aria-label={t.video.forward30}
              disabled={failed}
              onClick={() => skip(30)}
            >
              <span className="video-cap">
                <svg viewBox="0 0 36 36" aria-hidden="true">
                  <path d="M7 11A13 13 0 1 1 5 20M7 4v7h7" transform="translate(36) scale(-1 1)" />
                  <text x="18" y="23.5" textAnchor="middle">
                    30
                  </text>
                </svg>
                <span className="video-label">{t.player.forward}</span>
              </span>
            </button>
            <label className="video-key video-choice">
              <span className="video-cap" aria-hidden="true">
                <b className="video-rate">{t.format.speed(speed)}</b>
                <span className="video-label">{t.player.speed}</span>
              </span>
              <select
                name="speed"
                aria-label={t.player.speed}
                value={String(speed)}
                onChange={(event) => setSpeed(Number(event.target.value))}
              >
                {speedOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="video-key video-choice">
              <span className="video-cap" aria-hidden="true">
                <svg
                  className="video-moon"
                  viewBox="0 0 36 36"
                  aria-hidden="true"
                  data-on={sleep !== "off" ? "" : undefined}
                >
                  <path className="paint" d="M20 3C2 4 0 29 18 32Q31 34 34 19C21 26 12 13 20 3Z" />
                  <path d="M11 16q2 3 5 0M16 23q2 2 4 0" />
                  <path className="zzz" d="M22 9h5l-5 5h5" />
                </svg>
                <span className="video-label">{sleepLabel}</span>
              </span>
              <select
                name="sleep"
                aria-label={t.player.sleepTimer}
                value={String(sleep)}
                onChange={(event) => setSleep(sleepOption(event.target.value))}
              >
                {sleepOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="video-legal">
            {/* biome-ignore lint/a11y/useSemanticElements: the notice stays a paragraph */}
            <p className="video-warning" role="status">
              {warningHidden ? t.video.hiddenWarning : t.video.hideWarning}
            </p>
            <div className="video-links">
              <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">
                {t.link.youtubeTerms}
              </a>
              <Link href={localPath(lang, "/privacy")}>{t.nav.privacy}</Link>
            </div>
          </div>
        </div>
      </div>
      <div className="video-mini" inert={!compact} style={fractionStyle}>
        <span className="video-mini-cover" aria-hidden="true">
          {cover === null ? (
            <svg className="video-cover-drawn" viewBox="0 0 200 200" aria-hidden="true">
              <rect width="200" height="200" fill="var(--bg)" />
              <g fill="var(--ink)" transform="translate(100 76) scale(.8)">
                <path d="M-80-48Q-30-65-4-28V62Q-35 33-80 49ZM80-48Q30-65 4-28V62Q35 33 80 49Z" />
              </g>
              <path d="M0 158H200V200H0Z" fill="var(--ink)" />
            </svg>
          ) : (
            // biome-ignore lint/performance/noImgElement: the static cover of the book
            <img src={cover} alt="" />
          )}
        </span>
        <span className="video-mini-text">
          <strong lang="ru">{track.title}</strong>
          <small>{failed ? t.video.unavailable : <span lang="ru">{track.show}</span>}</small>
        </span>
        <button type="button" className="video-mini-toggle" aria-label={playName} onClick={toggle}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d={
                running
                  ? "M5 3h5v18H5zM14 3h5v18h-5z"
                  : "M5 3.8Q5 1 7.5 2.5L21 10.6Q23.5 12 21 13.5L7.5 21.5Q5 23 5 20Z"
              }
            />
          </svg>
        </button>
        <button
          type="button"
          className="video-mini-expand"
          ref={expandRef}
          aria-label={t.video.expand}
          aria-expanded={expanded}
          aria-controls="video-full"
          onClick={expand}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m5 15 7-7 7 7" />
          </svg>
        </button>
        <span className="video-mini-progress" aria-hidden="true" />
      </div>
      {/* The visible message is hidden until the failure, so it cannot announce itself. */}
      <output className="sr">{failed ? t.video.unavailable : ""}</output>
    </section>
  );
}

function Reel() {
  return (
    <svg className="video-reel" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="48" fill="#141412" />
      <g stroke="#473a30">
        <circle cx="50" cy="50" r="44" fill="#806851" />
        <circle cx="50" cy="50" r="40" />
        <circle cx="50" cy="50" r="36" />
        <circle cx="50" cy="50" r="32" />
      </g>
      <circle cx="50" cy="50" r="26" fill="#191916" />
      <g className="video-hub" stroke="var(--black)" fill="var(--black)">
        <path
          className="paint"
          transform="translate(18 18)"
          d="M32 9 37 10 38 16 43 18 48 15 52 20 48 25 49 30 55 32 54 38 48 39 45 43 48 48 43 52 38 48 33 49 32 55 26 54 25 48 20 46 15 49 11 44 15 39 14 33 9 32 10 26 16 25 18 20 15 15 20 11 25 15 30 14Z"
        />
        <circle cx="50" cy="50" r="10" />
        <circle cx="50" cy="36" r="2.3" />
      </g>
    </svg>
  );
}
