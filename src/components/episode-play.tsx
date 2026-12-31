"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { useLang, useTexts } from "@/i18n/client";
import { move, OUT } from "@/motion/moves";
import { toggleTrack } from "@/player/player";
import type { Track } from "@/player/state";
import { usePlayer } from "@/player/use-player";
import { TitleName } from "./title-name";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type ShownState = "idle" | "loading" | "playing" | "paused" | "failed" | "ended";
type IconName = "play" | "pause" | "wait";

function iconFor(state: ShownState): IconName {
  if (state === "playing") return "pause";
  if (state === "loading") return "wait";
  return "play";
}

const ENTER = [
  { transform: "scale(.55)", opacity: 0 },
  { transform: "scale(1)", opacity: 1 },
];
const LEAVE = [
  { transform: "scale(1)", opacity: 1 },
  { transform: "scale(.55)", opacity: 0 },
];

export function EpisodePlay({
  queue,
  index,
  title,
}: {
  queue: Track[];
  index: number;
  title: string;
}) {
  const lang = useLang();
  const t = useTexts();
  const trackId = queue[index]?.id;
  const shown = usePlayer((player): ShownState => {
    if (player.status === "off" || player.queue[player.index]?.id !== trackId) return "idle";
    return player.status;
  });
  const playing = shown === "playing";
  const current = shown !== "idle";
  const icon = iconFor(shown);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const previousIcon = useRef<IconName>(icon);

  useIsoLayoutEffect(() => {
    const item = buttonRef.current?.closest("li");
    if (item === null || item === undefined) return;
    if (!current) return;
    item.setAttribute("aria-current", "true");
    return () => item.removeAttribute("aria-current");
  }, [current]);

  useIsoLayoutEffect(() => {
    const before = previousIcon.current;
    if (before === icon) return;
    previousIcon.current = icon;
    const button = buttonRef.current;
    if (button === null) return;
    for (const part of button.querySelectorAll<HTMLElement>(":scope > .fresh-icon")) {
      const wasOn = part.dataset.icon === before;
      const isOn = part.dataset.icon === icon;
      if (wasOn === isOn) continue;
      move(part, isOn ? ENTER : LEAVE, { duration: isOn ? 220 : 160, easing: OUT });
    }
  }, [icon]);

  if (trackId === undefined) return null;

  const label = playing || shown === "loading" ? t.player.pauseOf(title) : t.player.listenOf(title);

  return (
    <button
      ref={buttonRef}
      type="button"
      className="fresh-play"
      data-state={shown}
      // While it loads the click pauses too.
      aria-label={lang === "ru" ? label : undefined}
      onClick={() => toggleTrack(queue, index)}
    >
      {lang === "en" ? (
        <span className="sr">
          <TitleName text={label} title={title} lang={lang} occurrence="last" />
        </span>
      ) : null}
      <span className="fresh-icon" data-icon="play" aria-hidden="true">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path
            d="M5 3.8Q5 1 7.5 2.5L21 10.6Q23.5 12 21 13.5L7.5 21.5Q5 23 5 20Z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      </span>
      <span className="fresh-icon" data-icon="pause" aria-hidden="true">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M5 3h5v18H5zM14 3h5v18h-5z" fill="currentColor" stroke="none" />
        </svg>
      </span>
      <span className="fresh-icon" data-icon="wait" aria-hidden="true">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M12 3a9 9 0 1 1-8 5" strokeWidth={2.2} />
        </svg>
      </span>
    </button>
  );
}
