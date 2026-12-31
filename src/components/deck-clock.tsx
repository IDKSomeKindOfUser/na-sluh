"use client";

import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { DeckMotion } from "@/motion/deck";
import { seek } from "@/player/player";
import { formatClock } from "@/player/time";
import { usePlayer } from "@/player/use-player";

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
  const position = usePlayer((state) => Math.floor(state.position));
  const duration = usePlayer((state) => state.duration);
  const failed = usePlayer((state) => state.status === "failed");
  const [held, setHeld] = useState<number | null>(null);
  const grabbed = useRef(false);
  const length = duration === null ? 0 : Math.floor(duration);
  const shown = Math.min(held ?? position, length > 0 ? length : Number.POSITIVE_INFINITY);
  const share = length > 0 ? shown / length : 0;

  useEffect(() => motion.current?.progress(share), [motion, share]);

  const release = () => {
    if (!grabbed.current) return;
    grabbed.current = false;
    motion.current?.release();
    if (held !== null) seek(held);
    setHeld(null);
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
          aria-label="Позиция в выпуске"
          aria-valuetext={`${formatClock(shown)} из ${formatClock(length)}`}
          onPointerDown={(event) => {
            if (event.button === 0) grabbed.current = true;
          }}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (!grabbed.current) {
              seek(next);
              return;
            }
            motion.current?.pull(next - shown);
            setHeld(next);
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
