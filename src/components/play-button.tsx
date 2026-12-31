"use client";

import { useEffect, useState } from "react";
import { useTexts } from "@/i18n/client";
import { toggleTrack } from "@/player/player";
import { type ResumePoint, resumePoint } from "@/player/resume";
import type { Track } from "@/player/state";
import { browserStorage } from "@/player/store";
import { usePlayer } from "@/player/use-player";
import { PauseIcon, PlayIcon } from "./icons";

/** The main play button of the newest playable podcast episode. */
export function PlayTrackButton({ track }: { track: Track }) {
  const t = useTexts();
  const legacyVideo = track.videoId !== undefined;
  const [saved, setSaved] = useState<ResumePoint | null>(null);
  const status = usePlayer((player) => player.status);
  const currentId = usePlayer((player) => player.queue[player.index]?.id ?? null);

  const active = status !== "off" && currentId === track.id;
  const playing = active && (status === "playing" || status === "loading");
  const mainLabel = playing
    ? t.player.pause
    : active || saved !== null
      ? t.player.resume
      : t.record.listenHere;

  useEffect(() => {
    const read = () => setSaved(resumePoint(browserStorage, [track.id]));
    read();
    // Pausing and finishing change the saved record without a storage event.
    if (status === "paused" || status === "ended") read();
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [track.id, status]);

  if (legacyVideo) return null;

  return (
    <button
      type="button"
      className="action book-go"
      data-state={playing ? "playing" : active ? "paused" : "idle"}
      aria-label={mainLabel}
      onClick={() => toggleTrack([track], 0)}
    >
      <span className="cap">
        <span className="book-go-text">
          <span className="book-go-main">
            {playing ? <PauseIcon /> : <PlayIcon />}
            {mainLabel}
          </span>
        </span>
      </span>
    </button>
  );
}
