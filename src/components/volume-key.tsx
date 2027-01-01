"use client";

import {
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTexts } from "@/i18n/client";
import { canSetVolume, getVolume, setVolume, subscribeVolume } from "@/player/volume";
import { EXIT_MS, VolumeMeter } from "./volume-meter";

export function VolumeKey() {
  const t = useTexts();
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);
  // The meter stays on the page while the panel leaves: a closed player has one slider, not two.
  const [mounted, setMounted] = useState(false);
  if (open && !mounted) setMounted(true);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const panelId = `volume-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const level = useSyncExternalStore(subscribeVolume, getVolume, () => 1);
  const value = Math.round(level * 100);

  useEffect(() => {
    setShown(canSetVolume());
  }, []);

  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  // The slider takes focus as soon as the panel appears.
  useEffect(() => {
    if (!open) return;
    sliderRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const wrap = wrapRef.current;
      const target = event.target;
      if (wrap !== null && target instanceof Node && wrap.contains(target)) return;
      setOpen(false);
    };
    const onWindowChange = () => setOpen(false);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", onWindowChange);
    window.addEventListener("resize", onWindowChange);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", onWindowChange);
      window.removeEventListener("resize", onWindowChange);
    };
  }, [open]);

  if (!shown) return null;

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    close(true);
  };

  const onBlur = (event: ReactFocusEvent<HTMLElement>) => {
    if (!open) return;
    const next = event.relatedTarget;
    const wrap = wrapRef.current;
    if (wrap !== null && next instanceof Node && wrap.contains(next)) return;
    setOpen(false);
  };

  const waves = value === 0 ? 0 : value < 50 ? 1 : 2;

  return (
    <div ref={wrapRef} className="deck-vol">
      <button
        ref={buttonRef}
        type="button"
        className="dk vol"
        aria-label={t.player.sound}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        // Safari does not focus a pressed button: without this the slider would lose focus,
        // close the panel and the same press would open it again.
        onMouseDown={(event) => {
          if (open) event.preventDefault();
        }}
        onClick={() => (open ? close(true) : setOpen(true))}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        <span className="cap">
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <path className="paint" d="M5 14h6l8-6v20l-8-6H5Z" />
            {waves === 0 ? <path d="M25 14l8 8M33 14l-8 8" /> : <path d="M25 14q5 4 0 8" />}
            {waves === 2 ? <path d="M29 10q7 8 0 16" /> : null}
          </svg>
          <span className="label">{t.player.sound}</span>
        </span>
      </button>
      <div
        id={panelId}
        className={`vol-panel${open ? " open" : ""}${value === 0 ? " mute" : ""}`}
        inert={!open}
      >
        {open || mounted ? (
          <VolumeMeter
            value={value}
            open={open}
            label={t.player.volume}
            percent={t.player.percent}
            onVolume={setVolume}
            inputRef={sliderRef}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
          />
        ) : null}
      </div>
    </div>
  );
}
