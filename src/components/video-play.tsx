"use client";

import { useEffect, useMemo, useState } from "react";
import { OutIcon } from "@/components/icons";
import { useTexts } from "@/i18n/client";
import { toggleTrack } from "@/player/player";
import { type ResumePoint, resumePoint } from "@/player/resume";
import type { Track } from "@/player/state";
import { browserStorage } from "@/player/store";
import { usePlayer } from "@/player/use-player";

export function VideoPlay({ track }: { track: Track }) {
  const t = useTexts();
  const [saved, setSaved] = useState<ResumePoint | null>(null);
  const status = usePlayer((player) => player.status);
  const currentId = usePlayer((player) => player.queue[player.index]?.id ?? null);
  const tracks = useMemo(() => [track], [track]);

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

  return (
    <>
      <div className="book-go-wrap">
        <button
          type="button"
          className="action book-go"
          data-state={playing ? "playing" : active ? "paused" : "idle"}
          aria-label={mainLabel}
          onClick={() => toggleTrack(tracks, 0)}
        >
          <span className="cap">
            <span className="book-go-text">
              <span className="book-go-main">{mainLabel}</span>
            </span>
          </span>
        </button>
      </div>
      <p className="book-note">
        {t.video.ardisNote}{" "}
        <a
          href={track.pageUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t.video.openAria}
        >
          {t.video.openLink}
          <OutIcon />
        </a>
      </p>
    </>
  );
}
