"use client";

import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import { useTexts } from "@/i18n/client";
import type { DeckMotion } from "@/motion/deck";
import { seek } from "@/player/player";
import { currentTrack } from "@/player/state";
import { formatClock } from "@/player/time";
import { useShown } from "@/player/use-player";

const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -5,
  ArrowDown: -5,
  ArrowRight: 5,
  ArrowUp: 5,
  PageDown: -60,
  PageUp: 60,
};

/** The time and the scale. While it is pulled the sound stays where it is, the reels follow. */
export function DeckClock({ motion }: { motion: RefObject<DeckMotion | null> }) {
  const t = useTexts();
  const position = useShown((state) => Math.floor(state.position));
  const duration = useShown((state) => state.duration);
  const failed = useShown((state) => state.status === "failed");
  const track = useShown((state) => currentTrack(state)?.id);
  // Both remember the episode: a pull that outlives it must not move the next one.
  const [pulled, setPulled] = useState<{ track: unknown; at: number } | null>(null);
  const grabbed = useRef<{ track: unknown; over?: boolean } | null>(null);
  const held = pulled !== null && pulled.track === track ? pulled.at : null;
  const length = duration === null ? 0 : Math.floor(duration);
  const shown = Math.min(held ?? position, length > 0 ? length : Number.POSITIVE_INFINITY);
  const share = length > 0 ? shown / length : 0;

  useEffect(() => motion.current?.progress(share), [motion, share]);

  // The episode changed under the hand: the reels are let go at once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new episode is the reason
  useEffect(() => motion.current?.release(), [motion, track]);

  const release = () => {
    const pull = grabbed.current;
    if (pull === null || pull.over) return;
    // Firefox sends one more `input` after the button is up: the pull is forgotten a moment later.
    pull.over = true;
    setTimeout(() => {
      if (grabbed.current === pull) grabbed.current = null;
    });
    motion.current?.release();
    if (held !== null) seek(held);
    setPulled(null);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step = KEY_STEPS[event.key];
    if (step === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    motion.current?.push(step > 0);
    seek(shown + step);
  };

  return (
    <div className="deck-clock" data-off={failed ? "" : undefined} inert={failed}>
      <span>{formatClock(shown)}</span>
      <div className="deck-seek" data-held={held === null ? undefined : ""}>
        <div className="deck-rail">
          <i className="deck-fill" style={{ transform: `scaleX(${share})` }} />
          <div className="deck-cursor" style={{ transform: `translateX(${share * 100}%)` }}>
            <i className="deck-handle" />
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(1, length)}
          step={1}
          value={Math.min(shown, Math.max(1, length))}
          disabled={length === 0}
          aria-label={t.player.positionEpisode}
          aria-valuetext={t.player.positionOf(formatClock(shown), formatClock(length))}
          onPointerDown={(event) => {
            if (event.button === 0) grabbed.current = { track };
          }}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (grabbed.current === null) {
              seek(next);
              return;
            }
            if (grabbed.current.over || grabbed.current.track !== track) return;
            motion.current?.pull(next - shown);
            setPulled({ track, at: next });
          }}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onBlur={release}
          onKeyDown={onKeyDown}
        />
      </div>
      <span>{length > 0 ? `−${formatClock(length - shown)}` : ""}</span>
    </div>
  );
}
